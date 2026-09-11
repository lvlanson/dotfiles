import AstalApps from "gi://AstalApps"
import Hyprland from "gi://AstalHyprland"
import { createBinding, For } from "ags"
import AppLookup from "../../utils/AppLookup"
import Gtk from "gi://Gtk?version=4.0"
import { execAsync } from "ags/process"


function getFocusClass(client: Hyprland.Client, focusedClient: Hyprland.Client) {
  const isTarget = focusedClient && client.address === focusedClient.address

  if (isTarget) {
    return "app-item app-item-active"
  } else {
    return "app-item app-item-inactive"
  }
}

function getAppIconCss(client: Hyprland.Client, iconTheme: Gtk.IconTheme, icon: string) {
  const iconInfo = iconTheme.lookup_icon(icon, null, 64, 1, 0, 0)
  const iconPath = iconInfo.get_file()?.get_path()
  return `background-image: url('file://${iconPath}');`
}

export default function AppIndicator() {

  const hypr = Hyprland.get_default()
  const apps = new AstalApps.Apps();
  const iconTheme = new Gtk.IconTheme();

  // loading all clients from hyprland
  const clients = createBinding(hypr, "clients")

  return (
    <box>
      {/* iterating over all clients*/}
      <For each={clients}>
        {(client) => {

          // get clientclass, if one is predefined, take that, otherweise take the one
          // saved in the theme, otherwise take the default "application-x-executable"
          const clientClass = AppLookup[client.class] ?? client.class ?? ""
          const windowApps = apps.exact_query(clientClass)
          const icon = windowApps.length > 0 ? windowApps[0].get_icon_name() : "application-x-executable"
          const focusedClientBinding = createBinding(hypr, "focusedClient")
          const iconClass = focusedClientBinding.as(focusedClient => getFocusClass(client, focusedClient))
          const iconCss = getAppIconCss(client, iconTheme, icon)
          return (
            <box class="hoverable" css="border-radius: 20px;">
              <button
                class={iconClass}
                css={iconCss}
                onClicked={() => {
                  const cmd = `hyprctl dispatch "hl.dsp.focus({ window = 'address:0x` + client.address + `'})"`
                  execAsync(cmd)
                  //execAsync(client.address)
                }}
              />
            </box>
          )
        }}
      </For>
    </box>
  )

}
