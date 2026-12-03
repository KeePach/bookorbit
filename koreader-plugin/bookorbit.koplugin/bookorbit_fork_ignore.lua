--[[--
Fork: folders whose books BookOrbit never hears about, such as the news downloader's articles.

A book opened from an ignored folder
  - is not added to KOReader's history (ReadHistory:addItem),
  - gets no reading statistics: the statistics plugin's ReaderReady is skipped for it, which leaves
    it as statistics leaves a picture document, with nothing recorded,
  - has no digest for BookOrbit (BookOrbit:getDocumentDigest returns nil), so the open, close,
    suspend and progress syncs all stop before anything reaches the server.

The sweep finds books only through statistics and history, so it never sees them either. The rule
goes by path alone: nothing is stored per book, and the list never grows with the books.

History entries already under a folder are removed when the folder is added, and once per start.
Statistics rows recorded before a folder was added stay until the user resets them.
]]
local Store = require("bookorbit_fork_store")

local Ignore = { deps = {} }

local folders_cache
local decisions = {}
local statistics_done = false
local history_cleaned = false

local function log(level, ...)
    local ok, logger = pcall(require, "logger")
    if ok and type(logger) == "table" and type(logger[level]) == "function" then pcall(logger[level], ...) end
end

function Ignore.deps.realpath(path)
    local ok, ffiutil = pcall(require, "ffi/util")
    if ok and type(ffiutil) == "table" and type(ffiutil.realpath) == "function" then
        local resolved_ok, resolved = pcall(ffiutil.realpath, path)
        if resolved_ok and type(resolved) == "string" and resolved ~= "" then return resolved end
    end
    return path
end

--- A folder as it is saved and compared: resolved, without a trailing slash. Nil for no path.
function Ignore.normalize(path)
    if type(path) ~= "string" or path == "" then return nil end
    local resolved = Ignore.deps.realpath(path)
    return (resolved:gsub("/+$", ""))
end

function Ignore.reload()
    folders_cache = nil
    decisions = {}
end

function Ignore.folders()
    if not folders_cache then
        local ok, saved = pcall(Store.readIgnoredFolders)
        folders_cache = {}
        for _, folder in ipairs(ok and type(saved) == "table" and saved or {}) do
            if type(folder) == "string" and folder ~= "" then table.insert(folders_cache, folder) end
        end
    end
    return folders_cache
end

local function under(path, folder)
    return path == folder or path:sub(1, #folder + 1) == folder .. "/"
end

function Ignore.isIgnored(file)
    if type(file) ~= "string" or file == "" then return false end
    local folders = Ignore.folders()
    if #folders == 0 then return false end
    local known = decisions[file]
    if known ~= nil then return known end
    -- The path as given and as resolved: a deleted file can't be resolved, and a link can point
    -- into an ignored folder.
    local paths = { file }
    local resolved = Ignore.deps.realpath(file)
    if type(resolved) == "string" and resolved ~= file then table.insert(paths, resolved) end
    local result = false
    for _, folder in ipairs(folders) do
        for _, path in ipairs(paths) do
            if under(path, folder) then result = true end
        end
    end
    decisions[file] = result
    return result
end

--- Removes history entries under the ignored folders. Returns how many were removed.
function Ignore.cleanHistory(ReadHistory)
    if #Ignore.folders() == 0 then return 0 end
    if type(ReadHistory) ~= "table" or type(ReadHistory.hist) ~= "table" or type(ReadHistory.removeItem) ~= "function" then
        log("warn", "BookOrbit fork: ReadHistory not as expected, ignored folders stay in history")
        return 0
    end
    local removed = 0
    for index = #ReadHistory.hist, 1, -1 do
        local item = ReadHistory.hist[index]
        if type(item) == "table" and Ignore.isIgnored(item.file) then
            ReadHistory:removeItem(item, index, true)
            removed = removed + 1
        end
    end
    if removed > 0 then
        if type(ReadHistory._flush) == "function" then
            ReadHistory:_flush()
        elseif type(ReadHistory.ensureLastFile) == "function" then
            ReadHistory:ensureLastFile()
        end
        log("info", "BookOrbit fork: removed", removed, "history entries from ignored folders")
    end
    return removed
end

--- Adds a folder. Returns true, or false and "invalid" / "exists".
function Ignore.add(path)
    local folder = Ignore.normalize(path)
    -- "" is the root folder: ignoring it would hide every book.
    if not folder or folder == "" then return false, "invalid" end
    local folders = {}
    for _, existing in ipairs(Ignore.folders()) do
        if existing == folder then return false, "exists" end
        table.insert(folders, existing)
    end
    table.insert(folders, folder)
    Store.saveIgnoredFolders(folders)
    Ignore.reload()
    return true
end

function Ignore.remove(folder)
    local folders, found = {}, false
    for _, existing in ipairs(Ignore.folders()) do
        if existing == folder then found = true else table.insert(folders, existing) end
    end
    if not found then return false end
    Store.saveIgnoredFolders(folders)
    Ignore.reload()
    return true
end

-- Hooks. Each returns true when it is in place, and leaves upstream alone when it can't be.

function Ignore.wrapHistory(ReadHistory)
    if type(ReadHistory) ~= "table" or type(ReadHistory.addItem) ~= "function" then return false end
    if ReadHistory.bookorbit_fork_ignore then return true end
    local original = ReadHistory.addItem
    ReadHistory.addItem = function(self, file, ...)
        local ok, ignored = pcall(Ignore.isIgnored, file)
        if ok and ignored then return end
        return original(self, file, ...)
    end
    ReadHistory.bookorbit_fork_ignore = true
    return true
end

--- The statistics plugin is loaded with dofile, so its class is found among the loaded plugins.
function Ignore.wrapStatistics(PluginLoader)
    local plugins = type(PluginLoader) == "table" and PluginLoader.enabled_plugins
    if type(plugins) ~= "table" then return false end
    for _, module in ipairs(plugins) do
        if type(module) == "table" and module.name == "statistics" then
            if module.bookorbit_fork_ignore then return true end
            -- KOReader wraps plugin handlers in a callable table, so this is not always a function.
            local original = module.onReaderReady
            if original == nil then return false end
            module.onReaderReady = function(self, ...)
                local document = self.document or (self.ui and self.ui.document)
                local ok, ignored = pcall(Ignore.isIgnored, document and document.file)
                if ok and ignored then return end
                return original(self, ...)
            end
            module.bookorbit_fork_ignore = true
            return true
        end
    end
    return false
end

function Ignore.wrapDigest(BookOrbit)
    if type(BookOrbit) ~= "table" or type(BookOrbit.getDocumentDigest) ~= "function" then return false end
    local original = BookOrbit.getDocumentDigest
    BookOrbit.getDocumentDigest = function(self, ...)
        local document = self.ui and self.ui.document
        local ok, ignored = pcall(Ignore.isIgnored, document and document.file)
        if ok and ignored then return nil end
        return original(self, ...)
    end
    return true
end

--- Runs from BookOrbit:init, when every plugin is loaded and before a book is ready.
function Ignore.onPluginsReady()
    if not statistics_done then
        statistics_done = true
        local ok, PluginLoader = pcall(require, "pluginloader")
        if not (ok and Ignore.wrapStatistics(PluginLoader)) then
            log("info", "BookOrbit fork: statistics plugin not found, nothing to keep out of it")
        end
    end
    if not history_cleaned then
        history_cleaned = true
        local ok, ReadHistory = pcall(require, "readhistory")
        if ok then Ignore.cleanHistory(ReadHistory) end
    end
end

function Ignore.install(BookOrbit)
    local ok, ReadHistory = pcall(require, "readhistory")
    if not (ok and Ignore.wrapHistory(ReadHistory)) then
        log("warn", "BookOrbit fork: ReadHistory.addItem not found, ignored folders still reach history")
    end
    if not Ignore.wrapDigest(BookOrbit) then
        log("warn", "BookOrbit fork: BookOrbit.getDocumentDigest not found, ignored folders still reach BookOrbit")
    end
    if type(BookOrbit.init) ~= "function" then
        log("warn", "BookOrbit fork: BookOrbit.init not found, ignored folders still get reading statistics")
        return
    end
    local original = BookOrbit.init
    BookOrbit.init = function(self, ...)
        local result = original(self, ...)
        local hooked, err = pcall(Ignore.onPluginsReady)
        if not hooked then log("warn", "BookOrbit fork: ignored folders hook failed:", err) end
        return result
    end
end

return Ignore
