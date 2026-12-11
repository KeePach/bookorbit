--[[--
Fewer e-ink refreshes while a catalog page's covers arrive.

Upstream downloads a page's missing covers three at a time and rebuilds the page after each three,
so a page of 12 new covers refreshes the screen four times. Here a rebuild that only shows newly
arrived covers waits while more of the page's covers are still coming, at most HOLD_S seconds; then
(or once the last of them is in) the page is rebuilt once with all of them. A rebuild for anything
else (a tap, a page turn, a download) is never held, and shows the covers that arrived too.

How a cover rebuild is told apart: runThumbnailWorker calls downloadThumbnailBatch and, in the same
synchronous run right after it, updateItems(nil, true). downloadThumbnailBatch is wrapped to mark
that moment; the mark is cleared on the next tick, so no other updateItems can see it.

  install(Catalog)   wraps Catalog.downloadThumbnailBatch, Catalog.updateItems, Catalog.runThumbnailWorker
]]
-- 6 s (was 3): 12 covers come in about 5 s (TK's Home, 4 batches 1-2 s apart), so a page of them is
-- one refresh, not two. Each e-ink refresh costs battery.
local Covers = { HOLD_S = 6 }

local function warn(...)
    local ok, logger = pcall(require, "logger")
    if ok and type(logger) == "table" and type(logger.warn) == "function" then pcall(logger.warn, ...) end
end

local clock = os.time

-- more of this page's covers are still to come
local function moreComing(self)
    local q = self.thumbnail_queue
    return type(q) == "table" and type(q.head) == "number" and type(q.tail) == "number" and q.head <= q.tail
end

function Covers.install(Catalog)
    if type(Catalog) ~= "table" then return end
    local download, update, worker = Catalog.downloadThumbnailBatch, Catalog.updateItems, Catalog.runThumbnailWorker
    if type(download) ~= "function" or type(update) ~= "function" or type(worker) ~= "function" then
        warn("BookOrbit fork: catalog cover functions not found, cover refreshes left as they are")
        return
    end
    local UIManager = require("ui/uimanager")

    local function flush(self)
        if not self._fork_covers_pending then return end
        self._fork_covers_pending, self._fork_covers_since = nil, nil
        if self.catalog_closed then return end
        return update(self, nil, true)
    end

    Catalog.downloadThumbnailBatch = function(self, ...)
        local results = { download(self, ...) }
        self._fork_covers_landed = true
        UIManager:nextTick(function() self._fork_covers_landed = nil end)
        return unpack(results)
    end

    Catalog.updateItems = function(self, select_number, no_recalculate_dimen, ...)
        local landed = self._fork_covers_landed
        self._fork_covers_landed = nil
        if landed and select_number == nil and moreComing(self) then
            local now = clock()
            if not self._fork_covers_since then
                self._fork_covers_since = now
                -- the longest it waits, even when the next covers are slow to come
                UIManager:scheduleIn(Covers.HOLD_S, function() flush(self) end)
            end
            if now - self._fork_covers_since < Covers.HOLD_S then
                self._fork_covers_pending = true
                return
            end
        end
        -- any rebuild shows every cover that has arrived, so nothing is held any more
        self._fork_covers_pending, self._fork_covers_since = nil, nil
        return update(self, select_number, no_recalculate_dimen, ...)
    end

    -- The page's covers are all done (the last batch may have brought none): show what was held.
    Catalog.runThumbnailWorker = function(self, generation, ...)
        if self._fork_covers_pending and not moreComing(self) then flush(self) end
        return worker(self, generation, ...)
    end
end

return Covers
