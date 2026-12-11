--[[--
Home redrawn once after its background update, not once plus once per three new covers.

Upstream shows the saved Home at once and updates it in the background; when the update comes in it
redraws the whole board, then downloads the new books' covers three at a time and redraws again
after each three. A Home with a random shelf brings new books, and so new covers, every time: TK's
Kobo showed 5 whole-screen refreshes in 6 s after opening Home (log of 12/11).

Here, for that background update only:
  - the same Home as on screen (ignoring when it was made): nothing is redrawn (unless the board
    was drawn while offline, as its top line then says Offline);
  - else its missing covers are downloaded first, quietly, then Home is switched once with them
    (at most WAIT_S; the update is dropped if the reader has moved on meanwhile, as upstream does).
Opening Home, a tap, Refresh, or a board edit that needs new shelves go through as upstream wrote them.

  install(Catalog)   wraps Catalog.loadDashboardRoot and Catalog.switchTo
]]
local Home = { WAIT_S = 20, MAX_COVERS = 36 }

local function log(level, ...)
    local ok, logger = pcall(require, "logger")
    if ok and type(logger) == "table" and type(logger[level]) == "function" then pcall(logger[level], ...) end
end

-- the dashboard as text, keys sorted, without what changes on every update but isn't drawn online
local IGNORED = { generatedAt = true }
local function serialize(value, out, depth)
    local kind = type(value)
    if kind == "table" then
        if depth > 12 then out[#out + 1] = "…" return end
        local keys = {}
        for k in pairs(value) do keys[#keys + 1] = k end
        table.sort(keys, function(a, b)
            local ta, tb = type(a), type(b)
            if ta ~= tb then return ta < tb end
            if ta == "number" or ta == "string" then return a < b end
            return tostring(a) < tostring(b)
        end)
        out[#out + 1] = "{"
        for _, k in ipairs(keys) do
            if not (depth == 0 and IGNORED[k]) then
                out[#out + 1] = tostring(k)
                out[#out + 1] = "="
                serialize(value[k], out, depth + 1)
                out[#out + 1] = ";"
            end
        end
        out[#out + 1] = "}"
    elseif kind == "string" then
        out[#out + 1] = string.format("%q", value)
    else
        out[#out + 1] = tostring(value)
    end
end

function Home.same(a, b)
    if type(a) ~= "table" or type(b) ~= "table" then return false end
    local sa, sb = {}, {}
    serialize(a, sa, 0)
    serialize(b, sb, 0)
    return table.concat(sa) == table.concat(sb)
end

-- the new Home's books whose covers aren't saved yet (as upstream's queue picks them)
local function missingCovers(self, dashboard)
    local books = type(self.dashboardBooks) == "function" and self.dashboardBooks(dashboard) or {}
    local out = {}
    for _, book in ipairs(books) do
        if #out >= Home.MAX_COVERS then break end
        local ok_path, cached = pcall(self.cachedThumbnailPath, self, book)
        if ok_path and type(book) == "table" and book.hasCover and not cached then
            out[#out + 1] = book
        end
    end
    return out
end

function Home.install(Catalog)
    if type(Catalog) ~= "table" then return end
    local load, switch = Catalog.loadDashboardRoot, Catalog.switchTo
    if type(load) ~= "function" or type(switch) ~= "function" or type(Catalog.downloadThumbnailBatch) ~= "function"
            or type(Catalog.cachedThumbnailPath) ~= "function" then
        log("warn", "BookOrbit fork: Home functions not found, Home refreshes left as they are")
        return
    end

    Catalog.loadDashboardRoot = function(self, replace, opts, ...)
        -- upstream numbers each request; this one is the next
        if type(opts) == "table" and opts.invisible and replace then
            self._fork_home_quiet = (self.dashboard_request_generation or 0) + 1
        else
            self._fork_home_quiet = nil
        end
        return load(self, replace, opts, ...)
    end

    Catalog.switchTo = function(self, title, item_table, context, push, ...)
        local quiet = self._fork_home_quiet
        local shown = self.current_context
        if not (quiet and not push and quiet == self.dashboard_request_generation
                and type(context) == "table" and context.kind == "dashboard" and type(context.dashboard) == "table"
                and type(shown) == "table" and shown.kind == "dashboard" and type(shown.dashboard) == "table") then
            return switch(self, title, item_table, context, push, ...)
        end
        self._fork_home_quiet = nil

        -- a board drawn before Wi-Fi came up says Offline at the top: that needs the redraw
        local drawn = type(self._board_ctx) == "table" and type(self._board_ctx.d) == "table" and self._board_ctx.d or nil
        local drawn_offline = drawn ~= nil and drawn.online == false
        if not drawn_offline and Home.same(shown.dashboard, context.dashboard) then
            -- keep the board on screen; only its data is the newer copy
            shown.dashboard, shown.stale = context.dashboard, false
            log("info", "BookOrbit fork: Home is the same after its update, not redrawn")
            return
        end

        local missing = missingCovers(self, context.dashboard)
        if #missing == 0 then
            return switch(self, title, item_table, context, push, ...)
        end

        local UIManager = require("ui/uimanager")
        local rest = { ... }
        local started = os.time()
        local done = false
        local function finish(why)
            if done then return end
            done = true
            -- the reader moved on (or Home closed): drop it, as upstream drops a late update
            if self.catalog_closed or self.current_context ~= shown then return end
            -- a page turned meanwhile is kept
            if shown.board_page then context.board_page = shown.board_page end
            log("info", string.format("BookOrbit fork: Home updated with %d new covers in one redraw (%s, %d s)",
                #missing, why, os.time() - started))
            switch(self, title, item_table, context, push, unpack(rest))
        end
        UIManager:scheduleIn(Home.WAIT_S, function() finish("waited too long") end)
        require("ui/trapper"):wrap(function()
            local generation = self.thumbnail_generation or 0
            local ok, results = pcall(self.downloadThumbnailBatch, self, missing, generation)
            -- not a cover batch of the worker's: no redraw is held for it (bookorbit_fork_covers)
            self._fork_covers_landed = nil
            -- nothing to mark: switchTo starts a fresh cover memo, which finds the new files, and
            -- queues any that failed for the worker to try again
            finish((ok and type(results) == "table") and "covers in" or "covers failed")
        end)
    end
end

return Home
