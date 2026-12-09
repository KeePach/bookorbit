--[[--
Fork: links books that are on this device but were never opened.

Upstream's sweep learns about books from KOReader's statistics and history, and both only hold books
that were opened. Before the sweep asks the server which books it knows, this adds every other book
file under the Home and download folders to the question. From there on it is the regular match: the
book is linked, shows as on this device, and nothing else is sent. A book without a KOReader sidecar
has no status, progress or highlights to upload, so its status in BookOrbit stays as it was.

Hashing is the slow part, so each file's hash is kept with its size and date in this module's own
file, and only new or changed files are read again. Upstream's path cache has no such check, so
never-opened files are kept out of it: Calibre may replace them before they are first opened.

bookorbit_sweep calls attach() once per run. Any failure in here is logged and the sweep goes on
with the books upstream found.
]]
local Unopened = { deps = {} }

Unopened.FILE = "bookorbit_fork_digests.lua"

-- The formats BookOrbit stores that KOReader opens. Anything else could never match.
local FORMATS = {
    epub = true, kepub = true, pdf = true, djvu = true, mobi = true, azw = true, azw3 = true,
    cbz = true, cbr = true, cb7 = true, fb2 = true,
}
local FOLDERS_PER_SLICE = 20
local SLICE_MS = 20
local SAVE_EVERY = 500

local function log(level, ...)
    local ok, logger = pcall(require, "logger")
    if ok and type(logger) == "table" and type(logger[level]) == "function" then pcall(logger[level], ...) end
end

local function gettext(text)
    local ok, translate = pcall(require, "gettext")
    return ok and type(translate) == "function" and translate(text) or text
end

local function lfs()
    return require("libs/libkoreader-lfs")
end

-- ---------------------------------------------------------------- device

--- KOReader's Home folder, or the device's own when none is set, and the download folder.
function Unopened.deps.roots()
    local settings = G_reader_settings
    if not settings then return {} end
    local roots = {}
    local home = settings:readSetting("home_dir")
    if not home then
        local ok, Device = pcall(require, "device")
        home = ok and type(Device) == "table" and Device.home_dir or nil
    end
    if type(home) == "string" then table.insert(roots, home) end
    local downloads = settings:readSetting("download_dir")
    if type(downloads) == "string" then table.insert(roots, downloads) end
    return roots
end

--- KOReader's own folder: its help pages and downloaded news are not library books.
function Unopened.deps.dataFolder()
    local ok, DataStorage = pcall(require, "datastorage")
    if not ok or type(DataStorage.getFullDataDir) ~= "function" then return nil end
    local dir_ok, dir = pcall(DataStorage.getFullDataDir, DataStorage)
    return dir_ok and type(dir) == "string" and dir or nil
end

function Unopened.deps.isIgnored(folder)
    return require("bookorbit_fork_ignore").isIgnored(folder)
end

--- The resolved path, the form KOReader's history uses too. Nil for the root folder or no folder.
function Unopened.deps.resolve(folder)
    return require("bookorbit_fork_ignore").normalize(folder)
end

function Unopened.deps.openStore()
    local DataStorage = require("datastorage")
    local settings = require("luasettings"):open(DataStorage:getSettingsDir() .. "/" .. Unopened.FILE)
    local store = { files = {} }
    local files = settings:readSetting("files")
    for path, known in pairs(type(files) == "table" and files or {}) do
        if type(known) == "table" and type(known.hash) == "string" then store.files[path] = known end
    end
    function store.save()
        settings:saveSetting("files", store.files)
        settings:flush()
    end
    return store
end

-- KOReader keeps using the hash in the sidecar for a book it has opened, so that one comes first,
-- as it does in upstream's sweep.
local function sidecarDigest(path)
    local DocSettings = require("docsettings")
    if not DocSettings:hasSidecarFile(path) then return nil end
    local digest = DocSettings:open(path):readSetting("partial_md5_checksum")
    return type(digest) == "string" and digest or nil
end

local function exists(path)
    return type(path) == "string" and lfs().attributes(path, "mode") == "file"
end

local function formatOf(name)
    local extension = name:match("%.([^.]+)$")
    return extension and FORMATS[extension:lower()] or false
end

function Unopened.titleOf(path)
    local name = path:match("([^/]+)$") or path
    local title = name:gsub("%.[^.]+$", ""):gsub("%.[Kk][Ee][Pp][Uu][Bb]$", "")
    return title ~= "" and title or name
end

-- ---------------------------------------------------------------- finding the files

local function addFolder(scan, folder, is_root)
    local resolved = Unopened.deps.resolve(folder)
    if not resolved or resolved == "" or scan.visited[resolved] then return end
    if not is_root and resolved == scan.data_folder then return end
    if Unopened.deps.isIgnored(resolved) then return end
    scan.visited[resolved] = true
    table.insert(scan.folders, resolved)
end

local function readFolder(scan, folder)
    local ok, iterator, dir_obj = pcall(lfs().dir, folder)
    if not ok then return end
    for name in iterator, dir_obj do
        -- Hidden entries are trash, thumbnails and unfinished downloads; .sdr folders are sidecars.
        if name:sub(1, 1) ~= "." and not name:match("%.sdr$") then
            local path = folder .. "/" .. name
            local attributes = lfs().attributes(path)
            local mode = attributes and attributes.mode
            if mode == "directory" then
                addFolder(scan, path)
            elseif mode == "file" and formatOf(name) and (attributes.size or 0) > 0 then
                table.insert(scan.books, { path = path, size = attributes.size, mtime = attributes.modification })
            end
        end
    end
end

-- ---------------------------------------------------------------- identifying them

-- The file at `path` is no longer the one this module linked as `digest`. Left in place, that link
-- would upload the new file's reading data to the old book. A copy that was never opened has
-- nothing else recorded under its hash, so the record goes; otherwise only its path does.
local function forgetCopy(ctx, path, digest)
    local book = ctx.state:getBook(digest)
    if book and book.file == path then book.file = nil end
    if ctx.candidates[digest] then return end
    if book and not book.file then ctx.state.books[digest] = nil end
    ctx.state.unmatched[digest] = nil
end

local function storeDigest(scan, entry, digest)
    scan.store.files[entry.path] = { size = entry.size, mtime = entry.mtime, hash = digest }
    scan.changed = true
    scan.unsaved = scan.unsaved + 1
    if scan.unsaved >= SAVE_EVERY then
        scan.unsaved = 0
        scan.store.save()
    end
end

local function identify(ctx, scan, entry)
    local path = entry.path
    scan.present[path] = true
    local known = scan.store.files[path]

    -- Upstream already has this file from the history: it was opened, so it is upstream's now.
    local opened_as = scan.from_history[path]
    if opened_as then
        if known then
            if known.hash ~= opened_as then forgetCopy(ctx, path, known.hash) end
            scan.store.files[path] = nil
            scan.changed = true
        end
        return
    end

    local digest = sidecarDigest(path)
    if not digest then
        if known and known.size == entry.size and known.mtime == entry.mtime then
            digest = known.hash
        else
            digest = require("util").partialMD5(path)
            if not digest then return end
            storeDigest(scan, entry, digest)
        end
        -- A downloaded book is in upstream's path cache, which would keep the replaced file's hash.
        local cached = ctx.state.files[path]
        if cached and cached ~= digest then ctx.state:repairFileIdentity(path, cached, digest) end
    end
    if known and known.hash ~= digest then
        forgetCopy(ctx, path, known.hash)
        if scan.store.files[path] == known then
            scan.store.files[path] = nil
            scan.changed = true
        end
    end
    entry.digest = digest
end

local function addCandidate(ctx, scan, entry)
    local digest, path = entry.digest, entry.path
    if not digest then return end
    local candidate = ctx.candidates[digest]
    if candidate and candidate.file then return end

    local book = ctx.state:getBook(digest)
    -- Of several identical copies, the one already linked stays linked.
    if book and book.file ~= path and exists(book.file) then path = book.file end

    if not candidate then
        candidate = {}
        ctx.candidates[digest] = candidate
        scan.added = scan.added + 1
    end
    if candidate.metadata_ambiguous then
        candidate.title, candidate.authors = nil, nil
    end
    candidate.metadata_ambiguous = false
    candidate.title = candidate.title or Unopened.titleOf(path)
    candidate.file = path
    candidate.source = "file"
    if book then
        candidate.book_file_id = book.fileId
        if book.file ~= path then
            book.file = path
            book.sidecarMtime = nil
        end
    end
end

local function forgetMissing(ctx, scan)
    for path, known in pairs(scan.store.files) do
        if not scan.present[path] and (not exists(path) or Unopened.deps.isIgnored(path)) then
            forgetCopy(ctx, path, known.hash)
            scan.store.files[path] = nil
            scan.changed = true
        end
    end
end

-- ---------------------------------------------------------------- the sweep's extra phase

local function newScan(ctx)
    local scan = {
        folders = {}, visited = {}, books = {}, present = {}, from_history = {},
        store = Unopened.deps.openStore(), changed = false, unsaved = 0, added = 0,
    }
    local data_folder = Unopened.deps.dataFolder()
    scan.data_folder = data_folder and Unopened.deps.resolve(data_folder)
    for digest, candidate in pairs(ctx.candidates) do
        if candidate.file then scan.from_history[candidate.file] = digest end
    end
    for _, root in ipairs(Unopened.deps.roots()) do addFolder(scan, root, true) end
    return scan
end

local function perBook(fn, scan)
    return function(ctx, entry)
        local ok, err = pcall(fn, ctx, scan, entry)
        if not ok then
            entry.digest = nil
            log("warn", "BookOrbit fork: could not check", entry.path, err)
        end
    end
end

--- Puts the search in front of the sweep's match step. `tools` are the sweep's own helpers, so the
--- search yields, shows progress and stops on cancel exactly as the rest of the sweep does.
function Unopened.attach(ctx, tools)
    local match = ctx.steps.match
    ctx.steps.match = function()
        local proceeded = false
        local function proceed()
            if proceeded then return end
            proceeded = true
            tools.step(ctx, match)
        end
        local function guarded(fn)
            return function()
                local ok, err = pcall(fn)
                if not ok then
                    log("warn", "BookOrbit fork: search for unopened books stopped:", err)
                    proceed()
                end
            end
        end

        local scan

        local finish = guarded(function()
            forgetMissing(ctx, scan)
            if scan.changed then scan.store.save() end
            log("info", "BookOrbit fork: found", #scan.books, "book files,", scan.added, "not in statistics or history")
            proceed()
        end)

        local addCandidates = guarded(function()
            tools.forEachChunk(ctx, scan.books, perBook(addCandidate, scan), { items = 200, elapsed_key = "enumerate_ms" }, finish)
        end)

        local identifyBooks = guarded(function()
            tools.forEachChunk(ctx, scan.books, perBook(identify, scan), {
                elapsed_key = "enumerate_ms",
                progress = function(_ctx, done, total)
                    local text = string.format(gettext("Reading books %d/%d"), done, total)
                    tools.setProgress(ctx, text, nil, text, done, total)
                end,
            }, addCandidates)
        end)

        local next_folder = 1
        local search
        search = guarded(function()
            local started = tools.nowMs()
            local last = next_folder + FOLDERS_PER_SLICE - 1
            while next_folder <= #scan.folders do
                if next_folder > last or tools.nowMs() - started >= SLICE_MS then
                    local text = gettext("Finding books")
                    tools.setProgress(ctx, text, nil, text)
                    return tools.chunk(ctx, search)
                end
                readFolder(scan, scan.folders[next_folder])
                next_folder = next_folder + 1
            end
            identifyBooks()
        end)

        guarded(function()
            scan = newScan(ctx)
            -- No folder to look in, so nothing can be told about the files seen before either.
            if #scan.folders == 0 then return proceed() end
            search()
        end)()
    end
end

return Unopened
