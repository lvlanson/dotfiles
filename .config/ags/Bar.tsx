import app from "ags/gtk4/app"
import GLib from "gi://GLib"
import Astal from "gi://Astal?version=4.0"
import Gtk from "gi://Gtk?version=4.0"
import Gdk from "gi://Gdk?version=4.0"
import Hyprland from "gi://AstalHyprland"
import AstalBattery from "gi://AstalBattery"
import AstalPowerProfiles from "gi://AstalPowerProfiles"
import AstalWp from "gi://AstalWp"
import AstalNetwork from "gi://AstalNetwork"
import AstalTray from "gi://AstalTray"
import AstalMpris from "gi://AstalMpris"
import AstalApps from "gi://AstalApps"
import { For, With, createBinding, onCleanup } from "ags"
import { createPoll } from "ags/time"
import { execAsync } from "ags/process"

const apps = new AstalApps.Apps();
const hypr = Hyprland.get_default();
const iconTheme = new Gtk.IconTheme();

const AppLookup = {
  "org.wezfurlong.wezterm": "wezterm"
}


function Mpris() {
  const mpris = AstalMpris.get_default();
  const players = createBinding(mpris, "players");
  return (
    <box class="island">
      <menubutton>
          <For each={players}>
            {(player) => {
              const playerName = (player.entry || player.identity || player.name || "").toLowerCase();
              const [app] = apps.exact_query(playerName);
              return  (
                <box class="app-icons"> 
                  <image visible={!!app.iconName} iconName={app?.iconName}  />
                </box>
              )
            }}
          </For>
        <popover> 
          <box spacing={4} orientation={Gtk.Orientation.VERTICAL}>
            <For each={players}>
              {(player) => (
                <box spacing={4} widthRequest={200} orientation={Gtk.Orientation.VERTICAL}>
                  <box overflow={Gtk.Overflow.HIDDEN} 
                       heightRequest={10} 
                       halign={Gtk.Align.CENTER}> 
                    <image
                      pixelSize={256}
                      heightRequest={56}
                      file={createBinding(player, "coverArt")}
                    />
                  </box>
                  <box
                    valign={Gtk.Align.CENTER}
                    orientation={Gtk.Orientation.VERTICAL}
                  >
                    <label xalign={0} label={createBinding(player, "title")} halign={Gtk.Align.CENTER}/>
                    <label xalign={0} label={createBinding(player, "artist")} halign={Gtk.Align.CENTER}/>
                  </box>
                  <box hexpand halign={Gtk.Align.CENTER}>
                    <button
                      onClicked={() => player.previous()}
                    >
                      <image iconName="media-seek-backward-symbolic" />
                    </button>
                    <button
                      onClicked={() => player.play_pause()}
                      visible={createBinding(player, "canControl")}
                    >
                      <box>
                        <image
                          iconName="media-playback-start-symbolic"
                          visible={createBinding(
                            player,
                            "playbackStatus",
                          )((s) => s !== AstalMpris.PlaybackStatus.PLAYING)}
                        />
                        <image
                          iconName="media-playback-pause-symbolic"
                          visible={createBinding(
                            player,
                            "playbackStatus",
                          )((s) => s === AstalMpris.PlaybackStatus.PLAYING)}
                        />
                      </box>
                    </button>
                    <button
                      onClicked={() => player.next()}
                    >
                      <image iconName="media-seek-forward-symbolic" />
                    </button>
                  </box>
                </box>
              )}
            </For>
          </box>
        </popover>
      </menubutton>
    </box>
  )
}

function Tray() {
  const tray = AstalTray.get_default()
  const items = createBinding(tray, "items")

  const init = (btn: Gtk.MenuButton, item: AstalTray.TrayItem) => {
    btn.menuModel = item.menuModel
    btn.insert_action_group("dbusmenu", item.actionGroup)
    item.connect("notify::action-group", () => {
      btn.insert_action_group("dbusmenu", item.actionGroup)
    })
  }

  return (
    <box>
      <For each={items}>
        {(item) => (
          <box class="island">
            <menubutton $={(self) => init(self, item)}>
              <image gicon={createBinding(item, "gicon")} />
            </menubutton>
          </box>
        )}
      </For>
    </box>
  )
}

function Wireless() {
  const network = AstalNetwork.get_default()
  const wifi = createBinding(network, "wifi")

  const sorted = (arr: Array<AstalNetwork.AccessPoint>) => {
    return arr.filter((ap) => !!ap.ssid).sort((a, b) => b.strength - a.strength)
  }

  async function connect(ap: AstalNetwork.AccessPoint) {
    // connecting to ap is not yet supported
    // https://github.com/Aylur/astal/pull/13
    try {
      await execAsync(`nmcli d wifi connect ${ap.bssid}`)
    } catch (error) {
      // you can implement a popup asking for password here
      console.error(error)
    }
  }

  return (
    <box visible={wifi(Boolean)}>
      <With value={wifi}>
        {(wifi) =>
          wifi && (
            <menubutton>
              <image iconName={createBinding(wifi, "iconName")} />
              <popover>
                <box orientation={Gtk.Orientation.VERTICAL}>
                  <For each={createBinding(wifi, "accessPoints")(sorted)}>
                    {(ap: AstalNetwork.AccessPoint) => (
                      <button onClicked={() => connect(ap)}>
                        <box spacing={4}>
                          <image iconName={createBinding(ap, "iconName")} />
                          <label label={createBinding(ap, "ssid")} />
                          <image
                            iconName="object-select-symbolic"
                            visible={createBinding(
                              wifi,
                              "activeAccessPoint",
                            )((active) => active === ap)}
                          />
                        </box>
                      </button>
                    )}
                  </For>
                </box>
              </popover>
            </menubutton>
          )
        }
      </With>
    </box>
  )
}

function AudioOutput() {
  const { defaultSpeaker: speaker } = AstalWp.get_default()!

  return (
    <box class="island">
      <menubutton>
        <image iconName={createBinding(speaker, "volumeIcon")} />
        <popover>
          <box>
            <slider
              widthRequest={260}
              onChangeValue={({ value }) => speaker.set_volume(value)}
              value={createBinding(speaker, "volume")}
            />
          </box>
        </popover>
      </menubutton>
    </box>
  )
}

function Battery() {
  const battery = AstalBattery.get_default()
  const powerprofiles = AstalPowerProfiles.get_default()

  const percent = createBinding(
    battery,
    "percentage",
  )((p) => `${Math.floor(p * 100)}%`)

  const setProfile = (profile: string) => {
    powerprofiles.set_active_profile(profile)
  }

  return (
    <box class="island">
      <menubutton visible={createBinding(battery, "isPresent")}>
       <box>
         <image iconName={createBinding(battery, "iconName")} />
         <label label={percent} />
       </box>
       <popover>
         <box orientation={Gtk.Orientation.VERTICAL}>
           {powerprofiles.get_profiles().map(({ profile }) => (
             <button onClicked={() => setProfile(profile)}>
               <label label={profile} xalign={0} />
             </button>
           ))}
         </box>
       </popover>
      </menubutton>
    </box>
  )
}

function Clock({ format = "%H:%M" }) {
  const time = createPoll("", 1000, () => {
    return GLib.DateTime.new_now_local().format(format)!
  })

  return (
    <box class="island">
      <menubutton>
        <label label={time}/>
        <popover>
          <Gtk.Calendar />
        </popover>
      </menubutton>
    </box>
  )
}

function WindowOverview(){
  const clients = createBinding(hypr, "clients");
  return (
    <box class="island inactive-button app-overview">
      <For each={clients}>
        {(client) => {
          const clientClass = AppLookup[client.class] ?? client.class ?? "";
          const windowApps = apps.exact_query(clientClass);
          const icon = windowApps.length > 0 ? windowApps[0].get_icon_name() : "application-x-executable";
          //print(client_class, apps.exact_query(client_class))
          return (
            <box class="window-item-animation" css={createBinding(hypr, "focusedClient").as(focusedClient => {
              const isTarget = focusedClient && client.address === focusedClient.address;
              return isTarget ? `
              background:radial-gradient(circle, rgba(255,255,255,1) 0%, rgba(255,255,255,0.1) 70%, rgba(255,255,255,0) 100%);
              border-radius: 20px;
              ` : "";
            })}>
              <box class="window-item-animation app-icons" css={createBinding(hypr, "focusedClient").as(focusedClient => {
                const isTarget = focusedClient && client.address === focusedClient.address;
                const imageSize = isTarget ? 25 : 15;
                const glow = isTarget ? 3: 0;
                const iconInfo = iconTheme.lookup_icon(icon, null, 16, 1, 0, 0);
                const iconPath = iconInfo.get_file().get_path();
                return `background-image: url("file://${iconPath}");
                        background-repeat: no-repeat;
                        background-position: center;
                        background-size: ${imageSize}px;
                        min-height: ${imageSize}px; 
                        min-width: ${imageSize}px;
                        box-shadow: 0 0 ${glow}px 0px rgba(255,255,255,${isTarget ? 0.4 : 0});
                        border-radius: 20px;
                        margin-right: 5px;
                        margin-left: 5px;`
              })}
            />
            </box>
          )
        }}
      </For>
    </box>
  )
}
function PowerButton(props){
  const cmd = props.cmd ?? "bash -c echo PowerButton Failed"
  return(
      <button widthRequest={10} class="embed-button" onClicked={()=> {execAsync(cmd)}}>
        <label label={props.icon}/>
        <box widthRequest={5}/>
        <label label={props.name}/>
      </button>
  )
}
function Power(){
  return (
    <box class="island">
      <menubutton class="button">
        <image iconName="system-shutdown-symbolic"/>
        <popover>
          <box orientation={Gtk.Orientation.VERTICAL} 
               halign={Gtk.Align.LEFT} 
               widthRequest={120}
               class="power-box">
            <PowerButton icon="󰐥" name="Shut Down" cmd="shutdown now"/>
            <PowerButton icon="󰜉" name="Reboot" cmd="reboot"/>
            <PowerButton icon="󰤄" name="Suspend" cmd="systemctl suspend"/>
            <PowerButton icon="" name="Lock" cmd="loginctl lock-session"/>
            <PowerButton icon="" name="Logout" cmd="hyprctl dispatch exit"/>
          </box>
        </popover>
      </menubutton>
    </box>
  )
}

function BlueTooth(){
  return(
    <box class="island">
      <menubutton class="button">
        <image iconName="bluetooth-symbolic"/>
        <popover>
        </popover>
      </menubutton>
    </box>
  )
}

export default function Bar({ gdkmonitor }: { gdkmonitor: Gdk.Monitor }) {
  let win: Astal.Window
  const { TOP, LEFT, RIGHT } = Astal.WindowAnchor

  onCleanup(() => {
    // Root components (windows) are not automatically destroyed.
    // When the monitor is disconnected from the system, this callback
    // is run from the parent <For> which allows us to destroy the window
    win.destroy()
  })

  return (
    <window
      $={(self) => (win = self)}
      visible
      namespace="my-bar"
      name={`bar-${gdkmonitor.connector}`}
      gdkmonitor={gdkmonitor}
      exclusivity={Astal.Exclusivity.EXCLUSIVE}
      anchor={TOP | LEFT | RIGHT}
      application={app}
      css="margin-bottom:2px;"
    >
      <centerbox>
        <box $type="start" class="start">
          <Clock />
          <Mpris />
        </box>
        <box $type="center">
          <WindowOverview />
        </box>
        <box $type="end" class="end">
          <Tray />
          <BlueTooth />
          <AudioOutput />
          <Power />
        </box>
      </centerbox>
    </window>
  )
}

function printAttributes(cls){
  const attributes = Object.getOwnPropertyNames(cls.prototype);
  
  attributes.sort().forEach(attr => {
    print(`- ${attr}`);
  });
}

