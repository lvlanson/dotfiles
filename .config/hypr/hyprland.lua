-- Without an explicit size, X11 apps (Steam) derive a 45px cursor from the screen height
hl.env("XCURSOR_SIZE", "24")
hl.env("HYPRCURSOR_SIZE", "24")

require("modules.globals")
require("modules.keybinds")
require("modules.monitors")
require("modules.autostart")
require("modules.general")
require("modules.window-rules")
require("modules.games")
require("modules.appearance")
require("modules.layouts")
require("modules.plugins")
require("modules.device-settings")

-- >>> nautilus-designer >>>
require("nautilus-designer")
-- <<< nautilus-designer <<<
