-- Fork: books opened from an ignored folder never reach history, reading statistics or BookOrbit.

local warnings = {}
package.loaded["logger"] = {
    dbg = function() end,
    info = function() end,
    warn = function(...) table.insert(warnings, table.concat({ ... }, " ")) end,
}
package.loaded["gettext"] = function(text) return text end

local files = {}
package.loaded["datastorage"] = {
    getSettingsDir = function() return "/settings" end,
    getFullDataDir = function() return "/mnt/onboard/.adds/koreader" end,
}
package.loaded["luasettings"] = {
    open = function(_self, path)
        files[path] = files[path] or {}
        local data = files[path]
        return {
            readSetting = function(_s, key) return data[key] end,
            saveSetting = function(_s, key, value) data[key] = value end,
            flush = function() end,
        }
    end,
}
package.loaded["libs/libkoreader-lfs"] = { dir = function() return function() return nil end end, attributes = function() return nil end }

local shown = {}
package.loaded["ui/uimanager"] = { show = function(_self, widget) table.insert(shown, widget) end }
local function widget(kind)
    return { new = function(_self, args) args.kind = kind; return args end }
end
package.loaded["ui/widget/infomessage"] = widget("info")
package.loaded["ui/widget/confirmbox"] = widget("confirm")

-- A history with the methods the fork uses, recording what it is asked to do.
local history = { hist = {}, flushes = 0, added = {} }
function history:addItem(file) table.insert(self.added, file); return true end
function history:removeItem(_item, index, no_flush)
    table.remove(self.hist, index)
    if not no_flush then self:_flush() end
end
function history:_flush() self.flushes = self.flushes + 1 end
package.loaded["readhistory"] = history

local statistics_ready = {}
local statistics_module = setmetatable({ name = "statistics" }, {})
-- KOReader wraps plugin handlers in a callable table: the original is not a plain function.
statistics_module.onReaderReady = setmetatable({}, {
    __call = function(_sandbox, instance, config) table.insert(statistics_ready, { instance = instance, config = config }) end,
})
local loader = { enabled_plugins = { { name = "coverbrowser" }, statistics_module } }
package.loaded["pluginloader"] = loader

package.path = "koreader-plugin/bookorbit.koplugin/?.lua;" .. package.path

local Store = require("bookorbit_fork_store")
local Ignore = require("bookorbit_fork_ignore")

-- realpath resolves one link; anything else comes back as given.
Ignore.deps.realpath = function(path)
    if path:sub(1, 6) == "/link/" then return "/mnt/onboard/.adds/koreader/news/" .. path:sub(7) end
    return path
end

local NEWS = "/mnt/onboard/.adds/koreader/news"

-- Nothing is ignored until a folder is chosen.
assert(Ignore.isIgnored(NEWS .. "/Feed/Article.epub") == false, "no folders, nothing ignored")

-- A folder is saved resolved, without its trailing slash, in its own file.
assert(Ignore.add(NEWS .. "/") == true, "the news folder is added")
assert(#Ignore.folders() == 1 and Ignore.folders()[1] == NEWS, "saved without the trailing slash")
assert(files["/settings/" .. Store.IGNORE_FILE].folders[1] == NEWS, "saved in the fork's ignore file")
assert(files["/settings/" .. Store.FILE] == nil, "the account file is not touched")
local again, reason = Ignore.add(NEWS)
assert(again == false and reason == "exists", "a folder is added once")
local root, root_reason = Ignore.add("/")
assert(root == false and root_reason == "invalid", "the root folder can't be ignored")
assert(Ignore.add(nil) == false, "no path, nothing added")

-- The rule is by path: inside the folder at any depth, never a sibling with the same prefix.
assert(Ignore.isIgnored(NEWS .. "/Feed/Article.epub"), "an article in a feed folder is ignored")
assert(Ignore.isIgnored(NEWS .. "/Article.epub"), "an article directly in the folder is ignored")
assert(Ignore.isIgnored(NEWS), "the folder itself is ignored")
assert(not Ignore.isIgnored(NEWS .. "2/Article.epub"), "a sibling folder with the same prefix is not ignored")
assert(not Ignore.isIgnored("/mnt/onboard/Books/Fic.epub"), "books elsewhere are not ignored")
assert(Ignore.isIgnored("/link/Article.epub"), "a path that resolves into the folder is ignored")
assert(not Ignore.isIgnored(nil) and not Ignore.isIgnored(""), "no file, not ignored")

-- A fresh start reads the saved list.
Ignore.reload()
assert(Ignore.isIgnored(NEWS .. "/Article.epub"), "the list survives a reload")

-- History: ignored books are never added; the rest are, untouched.
assert(Ignore.wrapHistory(history) == true, "history is wrapped")
local wrapped_add = history.addItem
assert(Ignore.wrapHistory(history) == true and history.addItem == wrapped_add, "history is wrapped once")
assert(history:addItem(NEWS .. "/Article.epub") == nil, "an article is not added")
assert(history:addItem("/mnt/onboard/Books/Fic.epub", 123) == true, "a book is added")
assert(#history.added == 1 and history.added[1] == "/mnt/onboard/Books/Fic.epub", "only the book reached history")

-- Entries already in history are removed, with one flush.
history.hist = {
    { file = NEWS .. "/One.epub" },
    { file = "/mnt/onboard/Books/Fic.epub" },
    { file = NEWS .. "/Feed/Two.epub" },
}
history.flushes = 0
assert(Ignore.cleanHistory(history) == 2, "both articles are removed")
assert(#history.hist == 1 and history.hist[1].file == "/mnt/onboard/Books/Fic.epub", "the book stays")
assert(history.flushes == 1, "history is saved once")
assert(Ignore.cleanHistory(history) == 0 and history.flushes == 1, "nothing to remove, nothing saved")

-- Statistics: an article is left uninitialised, so nothing is recorded; a book is untouched.
assert(Ignore.wrapStatistics(loader) == true, "the statistics plugin is found and wrapped")
local article_stats = { document = { file = NEWS .. "/Article.epub" } }
statistics_module.onReaderReady(article_stats, "config")
assert(#statistics_ready == 0, "statistics never start for an article")
local book_stats = { ui = { document = { file = "/mnt/onboard/Books/Fic.epub" } } }
statistics_module.onReaderReady(book_stats, "config")
assert(#statistics_ready == 1 and statistics_ready[1].instance == book_stats and statistics_ready[1].config == "config",
    "statistics start for a book with their own arguments")
assert(Ignore.wrapStatistics({ enabled_plugins = {} }) == false, "no statistics plugin, nothing wrapped")
assert(Ignore.wrapStatistics(nil) == false, "no loader, nothing wrapped")

-- BookOrbit: an article has no digest, so every sync for it stops; a book keeps its digest.
local BookOrbit = { getDocumentDigest = function() return "digest" end }
assert(Ignore.wrapDigest(BookOrbit) == true, "the digest is wrapped")
local open_article = setmetatable({ ui = { document = { file = NEWS .. "/Article.epub" } } }, { __index = BookOrbit })
local open_book = setmetatable({ ui = { document = { file = "/mnt/onboard/Books/Fic.epub" } } }, { __index = BookOrbit })
local no_book = setmetatable({}, { __index = BookOrbit })
assert(open_article:getDocumentDigest() == nil, "an article has no digest")
assert(open_book:getDocumentDigest() == "digest", "a book keeps its digest")
assert(no_book:getDocumentDigest() == "digest", "without an open document the upstream function decides")

-- Removing the folder brings everything back.
assert(Ignore.remove(NEWS) == true, "the folder is removed")
assert(Ignore.remove(NEWS) == false, "a folder that isn't there is not removed")
assert(not Ignore.isIgnored(NEWS .. "/Article.epub"), "articles count again")
assert(open_article:getDocumentDigest() == "digest", "an article has a digest again")

-- install(): history and digest right away; statistics and the history clean-up at the first init,
-- when every plugin is loaded.
package.loaded["bookorbit_fork_ignore"] = nil
statistics_module.onReaderReady = function() end
statistics_module.bookorbit_fork_ignore = nil
history.addItem = function(self, file) table.insert(self.added, file); return true end
history.bookorbit_fork_ignore = nil
local Fresh = require("bookorbit_fork_ignore")
Fresh.deps.realpath = Ignore.deps.realpath
assert(Fresh.add(NEWS) == true, "the folder is added again")
history.hist = { { file = NEWS .. "/Old.epub" } }
local inits = 0
local Plugin = {
    init = function() inits = inits + 1; return "init result" end,
    getDocumentDigest = function() return "digest" end,
}
Fresh.install(Plugin)
assert(history.bookorbit_fork_ignore == true, "history is wrapped at install")
assert(setmetatable({ ui = { document = { file = NEWS .. "/A.epub" } } }, { __index = Plugin }):getDocumentDigest() == nil,
    "the digest is wrapped at install")
assert(#history.hist == 1 and not statistics_module.bookorbit_fork_ignore, "nothing else happens before init")
assert(Plugin.init({}) == "init result" and inits == 1, "init runs and keeps its result")
assert(statistics_module.bookorbit_fork_ignore == true, "statistics are wrapped at the first init")
assert(#history.hist == 0, "old history entries are removed at the first init")
history.hist = { { file = NEWS .. "/Later.epub" } }
Plugin.init({})
assert(inits == 2 and #history.hist == 1, "the clean-up runs once per start")

-- A missing hook is logged and skipped, never raised.
package.loaded["bookorbit_fork_ignore"] = nil
local Bare = require("bookorbit_fork_ignore")
package.loaded["readhistory"] = {}
warnings = {}
Bare.install({})
local function hasWarning(text)
    for _, warning in ipairs(warnings) do
        if warning:find(text, 1, true) then return true end
    end
    return false
end
assert(hasWarning("ReadHistory.addItem not found"), "a missing history hook is logged")
assert(hasWarning("getDocumentDigest not found"), "a missing digest hook is logged")
assert(hasWarning("BookOrbit.init not found"), "a missing init is logged")
package.loaded["readhistory"] = history

-- The menu: lists the folders, adds one with the folder picker, removes one after confirming.
package.loaded["bookorbit_fork_ignore"] = Fresh
package.loaded["bookorbit_fork_ignore_ui"] = nil
local UI = require("bookorbit_fork_ignore_ui")
assert(Fresh.remove(NEWS) == true, "start with no folders")
local entry = UI.menuItem()
assert(entry.text_func() == "Folders to ignore", "no count without folders")
local items = entry.sub_item_table_func()
assert(items[1].text == "Add folder…" and items[2].enabled == false, "an empty list says so")

local picker_start
UI.deps.chooseFolder = function(start, on_chosen)
    picker_start = start
    on_chosen(NEWS .. "/")
end
history.hist = { { file = NEWS .. "/Old.epub" }, { file = "/mnt/onboard/Books/Fic.epub" } }
local menu = { item_table = items, updates = 0 }
function menu:updateItems() self.updates = self.updates + 1 end
shown = {}
items[1].callback(menu)
assert(picker_start == "/mnt/onboard/.adds/koreader", "the picker starts in KOReader's folder")
assert(Fresh.folders()[1] == NEWS, "the chosen folder is saved")
assert(#history.hist == 1, "its history entries are removed right away")
assert(menu.item_table == items and items[2].text == NEWS and menu.updates == 1, "the open submenu shows the new folder")
assert(shown[1].kind == "info" and shown[1].text:find("Removed 1 of them from history.", 1, true), "the user is told what changed")
assert(entry.text_func() == "Folders to ignore (1)", "the count shows")

shown = {}
items[1].callback(menu)
assert(shown[1].text == "That folder is already ignored.", "adding it twice says so")

shown = {}
items[2].callback(menu)
assert(shown[1].kind == "confirm" and shown[1].text:find(NEWS, 1, true), "removing asks first, naming the folder")
shown[1].ok_callback()
assert(#Fresh.folders() == 0, "confirmed, the folder is removed")
assert(items[2].enabled == false and menu.updates == 2, "the submenu shows the empty list again")

print("bookorbit_fork_ignore_test: ok")
