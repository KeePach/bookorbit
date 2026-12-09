--[[--
Fork: links a book whose file changed on the device to its BookOrbit file.

The plugin keys every book by the hash of its file, so a fic that Calibre sends again after an
update looks like a new, unknown book. After the regular match check, each hash it could not match
gets the BookOrbit file it belongs to, found by the book's Calibre uuid (asked from the server) or
else by the path the same book had before. A second match check with that file id lets the server
create the link through its own existing path; already matched hashes are never touched.

The path index is this fork's own settings file, so upstream's sync state is only ever read.
]]
local Calibre = require("bookorbit_fork_calibre")
local Store = require("bookorbit_fork_store")

local Link = {}

local function log(level, ...)
    local ok, logger = pcall(require, "logger")
    if ok and type(logger) == "table" and type(logger[level]) == "function" then pcall(logger[level], ...) end
end

Link.STATE_FILE = Store.FILE
Link.RESOLVE_PATH = "/koreader/plugin/fork/calibre-resolve"
local RESOLVE_BATCH = 500

-- server_url -> true once the server answered that it has no resolve endpoint.
local resolve_unsupported = {}

local function currentDocument()
    local ok, ReaderUI = pcall(require, "apps/reader/readerui")
    local document = ok and ReaderUI and ReaderUI.instance and ReaderUI.instance.document
    if not document or type(document.file) ~= "string" then return nil, nil end
    local props_ok, props = pcall(function() return document:getProps() end)
    return document.file, props_ok and type(props) == "table" and props.identifiers or nil
end

-- The device path a candidate stands for. An open-book check carries no path, only one hash.
local function candidatePath(hashes, candidate)
    if type(candidate.file) == "string" then return candidate.file, nil end
    if candidate.source == "current_file" and #hashes == 1 then return currentDocument() end
    return nil, nil
end

local function useFile(candidate, book_file_id)
    candidate.book_file_id = book_file_id
    if candidate.source ~= "file" and candidate.source ~= "current_file" then candidate.source = "file" end
end

local function resolveUuids(client, uuids)
    local found = {}
    if #uuids == 0 or resolve_unsupported[client.server_url or ""] then return found end
    for offset = 1, #uuids, RESOLVE_BATCH do
        local batch = { unpack(uuids, offset, math.min(offset + RESOLVE_BATCH - 1, #uuids)) }
        local body, err = client:request("POST", Link.RESOLVE_PATH, { uuids = batch })
        if not body then
            if err == 404 then resolve_unsupported[client.server_url or ""] = true end
            log("warn", "BookOrbit fork: calibre resolve failed:", err)
            return found
        end
        for _, match in ipairs(type(body.matches) == "table" and body.matches or {}) do
            if type(match) == "table" and Calibre.isUuid(match.uuid) and match.bookFileId then
                found[match.uuid:lower()] = match.bookFileId
            end
        end
    end
    return found
end

--- Gives each unmatched candidate the BookOrbit file it belongs to. Returns the hashes it filled in.
function Link.enrich(client, hashes, candidates)
    local filled = {}
    if type(candidates) ~= "table" or #hashes == 0 then return filled end
    Calibre.forgetMisses()
    local account = Store.open(client).account

    local by_uuid, uuids, by_path = {}, {}, {}
    for _, hash in ipairs(hashes) do
        local candidate = candidates[hash]
        if type(candidate) == "table" and not candidate.book_file_id then
            local path, identifiers = candidatePath(hashes, candidate)
            local uuid = (path and Calibre.uuidForPath(path)) or Calibre.uuidFromIdentifiers(identifiers)
            if uuid then
                if not by_uuid[uuid] then
                    by_uuid[uuid] = {}
                    table.insert(uuids, uuid)
                end
                table.insert(by_uuid[uuid], hash)
            end
            local known = path and account.paths[path]
            if type(known) == "table" and known.bookFileId and known.hash ~= hash then by_path[hash] = known.bookFileId end
        end
    end

    local resolved = resolveUuids(client, uuids)
    local seen = {}
    for uuid, file_id in pairs(resolved) do
        for _, hash in ipairs(by_uuid[uuid] or {}) do
            useFile(candidates[hash], file_id)
            seen[hash] = true
            table.insert(filled, hash)
        end
    end
    for _, hash in ipairs(hashes) do
        if not seen[hash] and by_path[hash] then
            useFile(candidates[hash], by_path[hash])
            table.insert(filled, hash)
        end
    end
    return filled
end

-- A new file at a path the fork knows, with more chapters than the one recorded there, is an
-- update that arrived outside the fork (Calibre over USB). It is recorded as pending and applied
-- once the sync is over (bookorbit_fork_updates_ui): applied now, the sync's own status step would
-- put BookOrbit's "finished" back. A metadata-only resend, an Embed metadata or a polish keeps the
-- same chapters and is left alone. Chapters are counted as files; a record from before that was
-- counted has only the chapter text, which decides then.
local function noteDeviceChange(account, path, known, new_measure, new_hash, book_id)
    if type(known) ~= "table" or known.hash == new_hash or type(new_measure) ~= "table" then return end
    local old_text = tonumber(known.textSize)
    if not old_text or old_text <= 0 or not new_measure.text then return end
    local old_chapters = tonumber(known.chapters)
    if old_chapters and old_chapters <= 0 then old_chapters = nil end
    local new_chapters = old_chapters and new_measure.chapters or nil
    local adds
    if old_chapters and new_chapters then adds = new_chapters > old_chapters else adds = new_measure.text > old_text end
    if not adds then return end
    account.pending_reopen = account.pending_reopen or {}
    account.pending_reopen[path] = { oldText = old_text, newText = new_measure.text, oldChapters = old_chapters,
        newChapters = new_chapters, hash = new_hash, bookId = book_id }
    log("info", "BookOrbit fork: new chapters arrived on the device:", path)
end

--- Remembers the path of every matched book, so the next version of its file links by path, and
--- the amount of chapter text it holds, so the next version can tell whether it adds chapters.
function Link.learn(client, hashes, candidates, body)
    if type(candidates) ~= "table" or type(body) ~= "table" or type(body.matches) ~= "table" then return end
    local Epub = require("bookorbit_fork_epub")
    local store = Store.open(client)
    local account = store.account
    local changed = false
    for _, match in ipairs(body.matches) do
        local candidate = type(match) == "table" and candidates[match.hash]
        local path = type(candidate) == "table" and candidatePath(hashes, candidate) or nil
        if path and match.bookFileId then
            local known = account.paths[path]
            local moved = type(known) ~= "table" or known.hash ~= match.hash or known.bookFileId ~= match.bookFileId
            if moved or known.textSize == nil then
                local measure_ok, measured = pcall(Epub.measure, path)
                measured = measure_ok and type(measured) == "table" and measured or nil
                if moved then noteDeviceChange(account, path, known, measured, match.hash, match.bookId) end
                account.paths[path] = { bookFileId = match.bookFileId, bookId = match.bookId, hash = match.hash,
                    textSize = measured and measured.text or 0, chapters = measured and measured.chapters or nil }
                changed = true
            end
        end
    end
    if changed then store.save() end
end

--- Wraps a match check: the regular check first, then one more for the hashes this module could link.
function Link.matchCheck(original, client, hashes, candidates)
    local body, err, errbody = original(client, hashes, candidates)
    if type(body) ~= "table" or type(candidates) ~= "table" then return body, err, errbody end

    local ok, fork_err = pcall(function()
        local matched = {}
        for _, match in ipairs(type(body.matches) == "table" and body.matches or {}) do
            if type(match) == "table" and match.hash then matched[match.hash] = true end
        end
        local unmatched = {}
        for _, hash in ipairs(hashes or {}) do
            if not matched[hash] then table.insert(unmatched, hash) end
        end
        local filled = Link.enrich(client, unmatched, candidates)
        if #filled > 0 then
            local again = original(client, filled, candidates)
            if type(again) == "table" and type(again.matches) == "table" then
                body.matches = body.matches or {}
                for _, match in ipairs(again.matches) do table.insert(body.matches, match) end
                body.libraryVersion = again.libraryVersion or body.libraryVersion
                log("info", "BookOrbit fork: linked", #again.matches, "of", #filled, "changed books")
            end
        end
        Link.learn(client, hashes or {}, candidates, body)
    end)
    if not ok then log("warn", "BookOrbit fork: linking skipped:", fork_err) end
    return body, err, errbody
end

function Link.resetForTests()
    resolve_unsupported = {}
end

return Link
