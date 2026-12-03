--[[--
Fork: BookOrbit > Folders to ignore. Lists the folders, adds one with KOReader's folder picker, and
stops ignoring one after a confirmation. See bookorbit_fork_ignore for what ignoring does.
]]
local Ignore = require("bookorbit_fork_ignore")

local UI = { deps = {} }

local function gettext(text)
    local ok, translate = pcall(require, "gettext")
    return ok and type(translate) == "function" and translate(text) or text
end

local function show(widget)
    require("ui/uimanager"):show(widget)
    return widget
end

local function info(text)
    local InfoMessage = require("ui/widget/infomessage")
    return show(InfoMessage:new{ text = text })
end

--- Where the picker starts: KOReader's own folder, which holds the news downloader's `news`.
function UI.deps.startFolder()
    local ok, DataStorage = pcall(require, "datastorage")
    if ok and type(DataStorage.getFullDataDir) == "function" then
        local dir_ok, dir = pcall(DataStorage.getFullDataDir, DataStorage)
        if dir_ok and type(dir) == "string" then return dir end
    end
    local home = G_reader_settings and G_reader_settings:readSetting("home_dir")
    return home or "/"
end

function UI.deps.chooseFolder(start, on_chosen)
    local PathChooser = require("ui/widget/pathchooser")
    show(PathChooser:new{
        select_directory = true,
        select_file = false,
        show_files = false,
        path = start,
        onConfirm = on_chosen,
    })
end

local function cleanHistory()
    local ok, ReadHistory = pcall(require, "readhistory")
    if not ok then return 0 end
    local cleaned, removed = pcall(Ignore.cleanHistory, ReadHistory)
    return cleaned and removed or 0
end

-- Rebuilds the open submenu in place: KOReader asks for sub_item_table_func only on entry.
local function refresh(touchmenu_instance)
    if type(touchmenu_instance) ~= "table" then return end
    local current = touchmenu_instance.item_table
    if type(current) == "table" then
        local fresh = UI.items()
        for index = #current, 1, -1 do current[index] = nil end
        for index, item in ipairs(fresh) do current[index] = item end
    end
    if type(touchmenu_instance.updateItems) == "function" then touchmenu_instance:updateItems() end
end

function UI.addFolder(touchmenu_instance)
    UI.deps.chooseFolder(UI.deps.startFolder(), function(path)
        local added, reason = Ignore.add(path)
        if not added then
            info(reason == "exists" and gettext("That folder is already ignored.")
                or gettext("That folder can't be ignored. Choose a folder inside the device's storage."))
            return
        end
        local removed = cleanHistory()
        refresh(touchmenu_instance)
        local text = gettext("Books opened from this folder are no longer added to history or reading statistics, and BookOrbit doesn't see them.")
            .. "\n\n" .. Ignore.normalize(path)
        if removed > 0 then
            text = text .. "\n\n" .. string.format(gettext("Removed %d of them from history."), removed)
        end
        text = text .. "\n\n" .. gettext("Books already read there keep their reading statistics. To remove those: Reading statistics > Reset statistics > Reset statistics per book. Then use Dismiss all in BookOrbit's Settings > KOReader on the web.")
        info(text)
    end)
end

function UI.confirmRemove(folder, touchmenu_instance)
    local ConfirmBox = require("ui/widget/confirmbox")
    show(ConfirmBox:new{
        text = gettext("Stop ignoring this folder?") .. "\n\n" .. folder .. "\n\n"
            .. gettext("Books opened from it will be added to history and reading statistics again, and BookOrbit will see them."),
        ok_text = gettext("Stop ignoring"),
        ok_callback = function()
            Ignore.remove(folder)
            refresh(touchmenu_instance)
        end,
    })
end

function UI.items()
    local items = {
        {
            text = gettext("Add folder…"),
            keep_menu_open = true,
            callback = function(touchmenu_instance) UI.addFolder(touchmenu_instance) end,
            separator = true,
        },
    }
    local folders = Ignore.folders()
    for _, folder in ipairs(folders) do
        table.insert(items, {
            text = folder,
            keep_menu_open = true,
            callback = function(touchmenu_instance) UI.confirmRemove(folder, touchmenu_instance) end,
        })
    end
    if #folders == 0 then
        table.insert(items, { text = gettext("No folders yet"), enabled = false })
    end
    return items
end

function UI.menuItem()
    return {
        text_func = function()
            local count = #Ignore.folders()
            if count == 0 then return gettext("Folders to ignore") end
            return string.format(gettext("Folders to ignore (%d)"), count)
        end,
        sub_item_table_func = function() return UI.items() end,
    }
end

return UI
