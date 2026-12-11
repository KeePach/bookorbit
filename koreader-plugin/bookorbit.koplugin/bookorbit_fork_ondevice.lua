--[[--
After a Sync now, this device's list of books is checked against the files again.

BookOrbit keeps the list of books on this device (StateManager.onDeviceMaps) until its own saved
state changes. A book deleted outside BookOrbit (KOReader's file browser, USB, Calibre) changes
nothing there, and a sync that finds nothing new saves nothing, so the deleted book stayed "on
device" (in BookOrbit and in OrbitShelf) until KOReader restarted.

After each sync the user starts, the list is built again in a background process, right after the
sync walked the book files (so checking them is quick and the screen never waits). Only when it
differs from the list in use does it replace it, the way any change does: BookOrbit's own views
notice the new generation and redraw. Nothing happens when the list is the same. When BookOrbit's
state changed while it worked (a download linked, say: that carries the old list forward rather
than rebuilding it), the check runs again a moment later, up to three times.

  refresh(plugin)            starts the check, returns at once
  differs(map, entries)      whether a { [id] = file } map and computeOnDeviceMaps' entries disagree
]]
local OnDevice = {}

local function log(level, ...)
    local ok, logger = pcall(require, "logger")
    if ok and type(logger) == "table" and type(logger[level]) == "function" then pcall(logger[level], ...) end
end

function OnDevice.differs(map, entries)
    if type(map) ~= "table" or type(entries) ~= "table" then return true end
    local n = 0
    for _, entry in ipairs(entries) do
        n = n + 1
        if type(entry) ~= "table" or map[entry.id] ~= entry.file then return true end
    end
    for _ in pairs(map) do n = n - 1 end
    return n ~= 0
end

local running = false
local RETRIES = 3

-- true: overtaken by a change of BookOrbit's state (checked again)
local function check(SM, client, expected)
    local completed, result = client:runInSubprocess(function()
        return SM.computeOnDeviceMaps()
    end)
    local computed = completed and type(result) == "table" and result.body or nil
    if type(computed) ~= "table" then
        log("warn", "BookOrbit fork: on-device list check failed:", type(result) == "table" and tostring(result.err) or "stopped")
        return
    end
    -- BookOrbit's state changed meanwhile: what was built may be out of date.
    if computed.generation ~= expected or SM.generation() ~= expected then return true end
    local current = SM.hasOnDeviceMaps() and SM.onDeviceMaps() or nil
    if current and not OnDevice.differs(current.byBookId, computed.bookEntries)
            and not OnDevice.differs(current.byFileId, computed.fileEntries) then
        return
    end
    -- A new generation, as after any change, so every view refreshes; the list just built is
    -- adopted for it (nothing else ran between the two calls).
    SM.invalidate()
    computed.generation = SM.generation()
    local adopted, err = SM.adoptOnDeviceMaps(computed)
    if not adopted then
        log("warn", "BookOrbit fork: on-device list not adopted:", tostring(err))
        return
    end
    local before = 0
    for _ in pairs(current and current.byBookId or {}) do before = before + 1 end
    log("info", string.format("BookOrbit fork: on-device list rebuilt after the sync: %d books (was %d)",
        #(computed.bookEntries or {}), before))
end

function OnDevice.refresh(plugin, attempt)
    attempt = attempt or 1
    if running then return end
    local ok_s, SM = pcall(require, "bookorbit_state_manager")
    if not (ok_s and type(SM) == "table" and type(SM.computeOnDeviceMaps) == "function"
            and type(SM.adoptOnDeviceMaps) == "function" and type(SM.generation) == "function"
            and type(SM.invalidate) == "function" and type(SM.hasOnDeviceMaps) == "function"
            and type(SM.onDeviceMaps) == "function") then
        log("warn", "BookOrbit fork: StateManager changed, on-device list check after sync disabled")
        return
    end
    local ok_t, Trapper = pcall(require, "ui/trapper")
    if not (ok_t and type(Trapper) == "table" and type(Trapper.wrap) == "function") then return end
    local ok_c, client = pcall(function() return plugin:newClient() end)
    if not (ok_c and type(client) == "table" and type(client.runInSubprocess) == "function") then return end
    running = true
    local expected = SM.generation()
    Trapper:wrap(function()
        local ok, overtaken = pcall(check, SM, client, expected)
        running = false
        if not ok then
            log("warn", "BookOrbit fork: on-device list check failed:", tostring(overtaken))
        elseif overtaken and attempt < RETRIES then
            local ok_u, UIManager = pcall(require, "ui/uimanager")
            if ok_u and type(UIManager) == "table" and type(UIManager.scheduleIn) == "function" then
                UIManager:scheduleIn(2, function() OnDevice.refresh(plugin, attempt + 1) end)
            end
        end
    end)
end

return OnDevice
