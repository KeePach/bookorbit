-- Fork: a catalog page's new covers refresh the screen once, not once per three covers. Runs
-- upstream's real cover worker (bookorbit_catalog_thumbnails) with the fork's wrappers installed.

local clock = 1000
os.time = function() return clock end -- luacheck: ignore

local tasks = {}
local function run(fn) table.insert(tasks, fn) end
package.loaded["ui/uimanager"] = {
    scheduleIn = function(_self, delay, fn) table.insert(tasks, { at = clock + (delay or 0), fn = fn }) end,
    nextTick = function(_self, fn) run({ at = clock, fn = fn }) end,
    getElapsedTimeSinceBoot = function() return clock end,
}
-- runs the tasks due within the next `seconds`, in time order, moving the clock to each
local function after(seconds)
    local target = clock + seconds
    while true do
        table.sort(tasks, function(a, b) return a.at < b.at end)
        local t = tasks[1]
        if not t or t.at > target then break end
        table.remove(tasks, 1)
        if t.at > clock then clock = t.at end
        t.fn()
    end
    if clock < target then clock = target end
end

package.loaded["ui/trapper"] = { wrap = function(_self, fn) fn() end }
package.loaded["ui/network/manager"] = {}
package.loaded["datastorage"] = { getDataDir = function() return "/tmp" end }
package.loaded["libs/libkoreader-lfs"] = { attributes = function() return nil end }
package.loaded["logger"] = { dbg = function() end, info = function() end, warn = function() end }
package.loaded["util"] = { makePath = function() return true end }
-- upstream's batch size: three covers per worker round
package.loaded["bookorbit_catalog_util"] = { THUMBNAIL_BATCH_SIZE = 3, cloneParams = function(p) return p end }
package.path = "koreader-plugin/bookorbit.koplugin/?.lua;" .. package.path

local Thumbnails = require("bookorbit_catalog_thumbnails")
local Catalog = {}
Thumbnails.install(Catalog)

-- "Downloads": every cover arrives, except the ids in fail
local fail = {}
Catalog.downloadThumbnailBatch = function(_self, batch)
    local results = {}
    for _, book in ipairs(batch) do
        if not fail[book.id] then results[tostring(book.id) .. "_0"] = true end
    end
    return results
end
local redraws = 0
Catalog.updateItems = function() redraws = redraws + 1 end

require("bookorbit_fork_covers").install(Catalog)

local function page(from, to)
    local items = {}
    for id = from, to do items[#items + 1] = { id = id, hasCover = true } end
    return items
end
local function newCatalog()
    local c = setmetatable({}, { __index = Catalog })
    c:initThumbnailCache()
    return c
end
local function equal(actual, expected, label)
    assert(actual == expected, label .. ": " .. tostring(actual) .. " ~= " .. tostring(expected))
end

-- 12 new covers (4 batches of 3): upstream rebuilt 4 times; now once, when the last is in.
local c = newCatalog()
c:scheduleThumbnailDownloads(page(1, 12))
after(1)
equal(redraws, 1, "one refresh for a page of 12 new covers")
assert(not c._fork_covers_pending, "nothing left waiting")

-- Slow covers: never more than HOLD_S (6 s) without showing what arrived.
redraws = 0
c = newCatalog()
local slow = Catalog.downloadThumbnailBatch
Catalog.downloadThumbnailBatch = function(self, batch, ...)
    clock = clock + 2 -- each batch takes 2 s
    return slow(self, batch, ...)
end
-- the fork wrapped the original: put the slow one under it
package.loaded["bookorbit_fork_covers"] = nil
local Covers = require("bookorbit_fork_covers")
local Plain = {}
Thumbnails.install(Plain)
Plain.downloadThumbnailBatch = Catalog.downloadThumbnailBatch
Plain.updateItems = function() redraws = redraws + 1 end
Covers.install(Plain)
c = setmetatable({}, { __index = Plain })
c:initThumbnailCache()
c:scheduleThumbnailDownloads(page(1, 12))
after(30)
-- batches land about 2 s apart: the first three held, the 4th (the last, 6 s after the 1st) shown
equal(redraws, 1, "covers 2 s apart: still one refresh")
-- very slow covers (4 s a batch): shown at least every 6 s
redraws = 0
Plain.downloadThumbnailBatch = function(self, batch, ...)
    clock = clock + 4
    return slow(self, batch, ...)
end
Plain.downloadThumbnailBatch, Plain.updateItems = Plain.downloadThumbnailBatch, function() redraws = redraws + 1 end
local Plain2 = {}
Thumbnails.install(Plain2)
Plain2.downloadThumbnailBatch = Plain.downloadThumbnailBatch
Plain2.updateItems = Plain.updateItems
Covers.install(Plain2)
c = setmetatable({}, { __index = Plain2 })
c:initThumbnailCache()
c:scheduleThumbnailDownloads(page(1, 12))
after(60)
-- batches at +4, +8, +12, +16: the 1st held, the 2nd held (4 s), the 3rd shown (8 s), the 4th shown
equal(redraws, 2, "very slow covers still show at least every 6 s")
Catalog.downloadThumbnailBatch = slow -- back to quick covers

-- A tap or page turn (any other rebuild) is never held, and takes the waiting covers with it.
redraws = 0
c = newCatalog()
c:scheduleThumbnailDownloads(page(1, 6))
clock = clock + 1
-- run only the first batch
table.sort(tasks, function(a, b) return a.at < b.at end)
local first = table.remove(tasks, 1)
first.fn()
assert(c._fork_covers_pending, "the first three are held while three more come")
equal(redraws, 0, "nothing drawn yet")
c:updateItems(2) -- the user moved the selection
equal(redraws, 1, "the user's rebuild happens at once")
assert(not c._fork_covers_pending, "and shows the held covers")
after(1)
equal(redraws, 2, "the last covers still show")

-- The last batch brings nothing (its covers failed): what was held still shows.
redraws = 0
c = newCatalog()
fail = { [4] = true, [5] = true, [6] = true }
c:scheduleThumbnailDownloads(page(1, 6))
after(1)
equal(redraws, 1, "held covers show when the rest failed")
fail = {}

-- The catalog closed while covers were held: nothing is drawn on a closed catalog.
redraws = 0
c = newCatalog()
c:scheduleThumbnailDownloads(page(1, 6))
clock = clock + 1
table.sort(tasks, function(a, b) return a.at < b.at end)
table.remove(tasks, 1).fn()
c.catalog_closed = true
c.thumbnail_generation = c.thumbnail_generation + 1 -- what closing does to the worker
after(5)
equal(redraws, 0, "a closed catalog is not redrawn")

-- The marker set after a download never reaches an unrelated rebuild later.
redraws = 0
c = newCatalog()
c:scheduleThumbnailDownloads(page(1, 3))
after(1)
equal(redraws, 1, "a page of three: one refresh, as before")
assert(c._fork_covers_landed == nil, "the marker is gone after the tick")

-- Upstream renamed something: nothing is wrapped.
local Bare = { updateItems = function() end }
Covers.install(Bare)
assert(Bare.downloadThumbnailBatch == nil, "nothing added")

print("bookorbit_fork_covers_test: ok")
