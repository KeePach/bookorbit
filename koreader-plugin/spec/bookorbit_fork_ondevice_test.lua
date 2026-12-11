-- Fork: after a Sync now, the list of books on this device is checked against the files again, so a
-- book deleted outside BookOrbit stops counting as on the device without restarting KOReader.

local function copy(value)
    if type(value) ~= "table" then return value end
    local result = {}
    for key, item in pairs(value) do result[key] = copy(item) end
    return result
end
local root = "/path/to/settings"
local disk = {}
package.loaded["datastorage"] = { getSettingsDir = function() return root end }
package.loaded["luasettings"] = {
    open = function(_, path)
        local data = copy(disk[path] or {})
        return {
            readSetting = function(_, key, fallback)
                if data[key] == nil then data[key] = fallback end
                return data[key]
            end,
            saveSetting = function(_, key, value) data[key] = value end,
            atomicFlush = function() disk[path] = copy(data); return true end,
        }
    end,
}
package.loaded["ffi/sha2"] = { md5 = function(value) return value:gsub("[^%w]", "_") end }
package.loaded["dump"] = function() return "{}" end
package.loaded["ffi/util"] = {}
local files = {}
package.loaded["libs/libkoreader-lfs"] = {
    attributes = function(path, attribute)
        if not files[path] then return nil end
        return attribute == "mode" and "file" or { mode = "file" }
    end,
}
local logs = {}
package.loaded["logger"] = {
    dbg = function() end,
    info = function(...) table.insert(logs, table.concat({ ... }, " ")) end,
    warn = function(...) table.insert(logs, "WARN " .. table.concat({ ... }, " ")) end,
}
-- Trapper runs the wrapped function at once; the "subprocess" runs inline, as on a device it
-- would in a child, and hands the result back the same way.
local wraps = 0
package.loaded["ui/trapper"] = { wrap = function(_self, fn) wraps = wraps + 1; fn() end }
local scheduled = {}
package.loaded["ui/uimanager"] = { scheduleIn = function(_self, _delay, fn) table.insert(scheduled, fn) end }
local before_child -- runs inside the "child", to change things while it works
local client = {
    runInSubprocess = function(_self, fn)
        if before_child then before_child() end
        local ok, body = pcall(fn)
        if not ok then return true, { err = tostring(body) } end
        return true, { body = copy(body) }
    end,
}
local plugin = { newClient = function() return client end }

package.path = "koreader-plugin/bookorbit.koplugin/?.lua;" .. package.path
local Manager = require("bookorbit_state_manager")
local OnDevice = require("bookorbit_fork_ondevice")

local function equal(actual, expected, label)
    assert(actual == expected, label .. ": " .. tostring(actual) .. " ~= " .. tostring(expected))
end
local function lastLog() return logs[#logs] or "" end

-- differs
assert(not OnDevice.differs({ [1] = "/a" }, { { id = 1, file = "/a" } }), "same map")
assert(OnDevice.differs({ [1] = "/a", [2] = "/b" }, { { id = 1, file = "/a" } }), "one gone")
assert(OnDevice.differs({ [1] = "/a" }, { { id = 1, file = "/c" } }), "moved")
assert(OnDevice.differs({}, { { id = 1, file = "/a" } }), "one more")
assert(OnDevice.differs(nil, {}), "no map")

-- Two linked books, both on the device; the list is built and cached.
Manager.setAccount({ server_url = "https://one.example/api/v1", username = "reader", userkey = "key" })
files["/books/a.cbz"], files["/books/b.cbz"] = true, true
Manager.linkFile("ha", 101, 1, "/books/a.cbz")
Manager.linkFile("hb", 102, 2, "/books/b.cbz")
local maps = Manager.onDeviceMaps()
equal(maps.byBookId[1], "/books/a.cbz", "book 1 on the device")
equal(maps.byBookId[2], "/books/b.cbz", "book 2 on the device")
local generation = Manager.generation()

-- Book 2 is deleted in KOReader's file browser: BookOrbit's state doesn't change, so the cached
-- list still has it (the bug).
files["/books/b.cbz"] = nil
equal(Manager.onDeviceMaps().byBookId[2], "/books/b.cbz", "upstream keeps the deleted book until a state change")

-- After the sync: the list is rebuilt, the deleted book is gone, and the generation moved so the
-- views refresh.
OnDevice.refresh(plugin)
equal(wraps, 1, "the check runs wrapped (in the background on a device)")
equal(Manager.onDeviceMaps().byBookId[2], nil, "the deleted book is no longer on the device")
equal(Manager.onDeviceMaps().byBookId[1], "/books/a.cbz", "the other book still is")
equal(Manager.onDeviceMaps().byFileId[102], nil, "its file id is gone too")
assert(Manager.generation() > generation, "a new generation, so BookOrbit's views redraw")
assert(Manager.hasOnDeviceMaps(), "the rebuilt list is cached for the new generation")
assert(lastLog():find("on-device list rebuilt after the sync: 1 books (was 2)", 1, true), lastLog())

-- Nothing changed: no new generation, nothing logged.
generation = Manager.generation()
local n_logs = #logs
OnDevice.refresh(plugin)
equal(Manager.generation(), generation, "an unchanged list keeps the generation")
equal(#logs, n_logs, "nothing to say")

-- The file is copied back: the next sync finds it again.
files["/books/b.cbz"] = true
OnDevice.refresh(plugin)
equal(Manager.onDeviceMaps().byBookId[2], "/books/b.cbz", "a book copied back is on the device again")

-- BookOrbit's state changes while the check runs (a download is linked: that carries the old list
-- forward, deleted book included): nothing is adopted then, and it is checked again shortly.
files["/books/b.cbz"] = nil
before_child = function()
    before_child = nil
    Manager.linkFile("hc", 103, 3, "/books/c.cbz"); files["/books/c.cbz"] = true
end
OnDevice.refresh(plugin)
equal(Manager.onDeviceMaps().byBookId[2], "/books/b.cbz", "an overtaken check adopts nothing (the link carried the old list)")
equal(#scheduled, 1, "it is checked again shortly")
table.remove(scheduled, 1)()
equal(Manager.onDeviceMaps().byBookId[2], nil, "the second check drops the deleted book")
equal(Manager.onDeviceMaps().byBookId[3], "/books/c.cbz", "and keeps the new download")

-- Overtaken every time: three tries, then it waits for the next sync.
local function busy() Manager.linkFile("h" .. tostring(math.random(1e9)), 999, 9, "/books/z.cbz") end
files["/books/z.cbz"] = true
local orig = client.runInSubprocess
client.runInSubprocess = function(self, fn) busy() return orig(self, fn) end
local wraps_before = wraps
OnDevice.refresh(plugin)
while #scheduled > 0 do table.remove(scheduled, 1)() end
client.runInSubprocess = orig
equal(wraps - wraps_before, 3, "three tries, then no more")

-- A failed check is logged and leaves things as they were.
client.runInSubprocess = function() return true, { err = "boom" } end
generation = Manager.generation()
OnDevice.refresh(plugin)
equal(Manager.generation(), generation, "a failed check changes nothing")
assert(lastLog():find("on-device list check failed: boom", 1, true), lastLog())

-- Without the state manager functions it needs, it says so once and does nothing.
local saved = Manager.adoptOnDeviceMaps
Manager.adoptOnDeviceMaps = nil
OnDevice.refresh(plugin)
Manager.adoptOnDeviceMaps = saved
assert(lastLog():find("StateManager changed", 1, true), lastLog())

print("bookorbit_fork_ondevice_test: ok")
