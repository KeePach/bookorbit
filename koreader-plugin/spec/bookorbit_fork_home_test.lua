-- Fork: Home's background update redraws once with its new covers, or not at all when it's the same.
-- Runs upstream's real loadDashboardRoot (bookorbit_catalog_dashboard) and cover worker
-- (bookorbit_catalog_thumbnails) with both fork wrappers (covers, Home) installed.

local clock = 1000
os.time = function() return clock end -- luacheck: ignore

local tasks = {}
package.loaded["ui/uimanager"] = {
    scheduleIn = function(_self, delay, fn) table.insert(tasks, { at = clock + (delay or 0), fn = fn }) end,
    nextTick = function(_self, fn) table.insert(tasks, { at = clock, fn = fn }) end,
    getElapsedTimeSinceBoot = function() return clock end,
}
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

-- Trapper:wrap runs at once, or (hold = true) later, as a slow download would
local held = {}
local hold = false
package.loaded["ui/trapper"] = { wrap = function(_self, fn) if hold then table.insert(held, fn) else fn() end end }
package.loaded["ui/network/manager"] = { isConnected = function() return true end }
package.loaded["datastorage"] = { getDataDir = function() return "/tmp" end }
local files = {}
package.loaded["libs/libkoreader-lfs"] = {
    attributes = function(path) return files[path] and "file" or nil end,
    dir = function() return function() return nil end end,
}
local infos = {}
package.loaded["logger"] = { dbg = function() end, warn = function() end,
    info = function(...) table.insert(infos, table.concat({ ... }, " ")) end }
package.loaded["util"] = { makePath = function() return true end }
package.loaded["bookorbit_catalog_util"] = { THUMBNAIL_BATCH_SIZE = 3, cloneParams = function(p) return p end }
package.loaded["bookorbit_gettext"] = function(s) return s end
package.loaded["bookorbit_capabilities"] = {}
package.loaded["bookorbit_dashboard_sections"] = {}
package.path = "koreader-plugin/bookorbit.koplugin/?.lua;" .. package.path

local Catalog = {}
require("bookorbit_catalog_thumbnails").install(Catalog)
require("bookorbit_catalog_dashboard").install(Catalog)

local downloads = 0
Catalog.downloadThumbnailBatch = function(self, batch)
    downloads = downloads + 1
    local results = {}
    for _, book in ipairs(batch) do
        local key = tostring(book.id) .. "_0"
        files[self.thumbnail_cache_dir .. "/" .. key .. ".jpg"] = true
        results[key] = true
    end
    return results
end
-- upstream's switchTo, the parts that matter here: a whole redraw and the new page's covers queued
local redraws = 0
Catalog.switchTo = function(self, title, items, context, push)
    self:cancelThumbnailJobs()
    self.current_context = context
    redraws = redraws + 1
    if context.kind == "dashboard" then self:scheduleThumbnailDownloads(self.dashboardBooks(context.dashboard)) end
end
Catalog.updateItems = function() redraws = redraws + 1 end
Catalog.runConnected = function(_self, fn) fn() end
local server -- what the background update brings
Catalog.dashboardRoot = function(self) return self:dashboardContext(server()) end

require("bookorbit_fork_covers").install(Catalog)
require("bookorbit_fork_home").install(Catalog)

local function books(from, to)
    local out = {}
    for id = from, to do out[#out + 1] = { id = id, hasCover = true } end
    return out
end
local function body(from, to, made)
    return { generatedAt = made or "t1", continueReading = books(1, 4), boardShelves = { random = books(from, to) } }
end
local function open(shown)
    local c = setmetatable({}, { __index = Catalog })
    c:initThumbnailCache()
    local _items, context = c:cachedDashboardContext(shown)
    c.current_context = context
    return c
end
local function equal(actual, expected, label)
    assert(actual == expected, label .. ": " .. tostring(actual) .. " ~= " .. tostring(expected))
end
local function saveCovers(c, from, to)
    for id = from, to do files[c.thumbnail_cache_dir .. "/" .. id .. "_0.jpg"] = true end
end

-- TK's Home: a random shelf brings 12 new books. Upstream: a redraw, then one per 3 covers (5).
-- Now: the 12 covers first, then one redraw.
local c = open(body(100, 111))
saveCovers(c, 1, 4); saveCovers(c, 100, 111)
server = function() return body(200, 211, "t2") end
redraws, downloads = 0, 0
c:loadDashboardRoot(true, { invisible = true })
after(30)
equal(redraws, 1, "one redraw for the update and its 12 new covers")
equal(downloads, 1, "the covers came in one go, before the redraw")
equal(c.current_context.dashboard.boardShelves.random[1].id, 200, "the new Home is shown")

-- The same Home (only when it was made differs): nothing redrawn, the newer copy kept.
server = function() return body(200, 211, "t3") end
redraws, downloads = 0, 0
local before = c.current_context
c:loadDashboardRoot(true, { invisible = true })
after(30)
equal(redraws, 0, "the same Home is not redrawn")
equal(downloads, 0, "nothing downloaded")
assert(c.current_context == before and c.current_context.dashboard.generatedAt == "t3" and c.current_context.stale == false,
    "the newer copy is kept under the board on screen")

-- The same Home, but the board on screen was drawn before Wi-Fi came up (says Offline): redrawn once.
c._board_ctx = { d = { online = false } }
server = function() return body(200, 211, "t3b") end
redraws, downloads = 0, 0
c:loadDashboardRoot(true, { invisible = true })
after(30)
equal(redraws, 1, "a board drawn offline is redrawn once")
c._board_ctx = { d = { online = true } }

-- New books whose covers are already saved: one redraw at once.
server = function() return body(100, 111, "t4") end
redraws, downloads = 0, 0
c:loadDashboardRoot(true, { invisible = true })
equal(redraws, 1, "redrawn at once when no cover is missing")
after(30)
equal(redraws, 1, "and nothing more")

-- A refresh the reader asked for (Refresh, not invisible) goes through as upstream wrote it.
server = function() return body(300, 305, "t5") end
redraws, downloads = 0, 0
c:loadDashboardRoot(true)
equal(redraws, 1, "switched at once")
after(30)
equal(redraws, 2, "and its covers drawn as they come (the cover change makes it one)")

-- The reader moved on while the covers were coming: the update is dropped, as upstream drops it.
server = function() return body(400, 411, "t6") end
redraws, downloads = 0, 0
hold = true
c:loadDashboardRoot(true, { invisible = true })
c.current_context = { kind = "books" } -- opened a shelf
hold = false
for _, fn in ipairs(held) do fn() end
held = {}
after(30)
equal(redraws, 0, "nothing drawn over the shelf the reader opened")

-- Covers slower than WAIT_S: Home is switched anyway at WAIT_S, once.
local _items, again = c:cachedDashboardContext(body(100, 111))
c.current_context = again
server = function() return body(500, 511, "t7") end
redraws = 0
hold = true
c:loadDashboardRoot(true, { invisible = true })
hold = false
after(19)
equal(redraws, 0, "still waiting for the covers")
after(1)
equal(redraws, 1, "switched after waiting WAIT_S")
after(10)
equal(redraws, 2, "the worker then brings the covers, one more redraw")
local switched = c.current_context
for _, fn in ipairs(held) do fn() end
held = {}
after(30)
equal(redraws, 2, "the late download switches nothing again")
assert(c.current_context == switched, "the same Home stays")

-- Upstream renamed something: nothing is wrapped.
local Bare = { switchTo = function() end }
require("bookorbit_fork_home").install(Bare)
assert(Bare.loadDashboardRoot == nil, "nothing added")

print("bookorbit_fork_home_test: ok")
