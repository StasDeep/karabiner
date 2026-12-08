import fs from "fs";
import { KarabinerRules, KeyCode } from "./types";
import { createHyperSubLayers, app, open, rectangle } from "./utils";

const WINDOWS_APP_BUNDLE_ID = "^com\\.microsoft\\.rdc\\.macos$";
// The key handed to the remote session as its Hyper prefix; the AutoHotkey
// script on the other end has to agree with it.
//
// Not f18: macOS holds that one as a system hotkey ("Select the previous input
// source", AppleSymbolicHotKeys 60), so it switches the input language on key
// down and never reaches the frontmost app at all. Not f13-f24 either — those
// do not survive Windows App's RDP path. A real modifier does, at the cost of
// arriving on the remote as a live Ctrl: see the note on the passthrough below.
const PASSTHROUGH_KEY = "right_control";
// Types the clipboard out key by key. The Windows App guest has its own
// clipboard, so a Cmd+V forwarded over RDP arrives with nothing behind it —
// this is what gets dictated text into the remote session.
const TYPE_CLIPBOARD_COMMAND = "raycast://script-commands/type-clipboard";
// How long after the first tap the second one still counts as a double tap
const DOUBLE_TAP_MILLISECONDS = 400;
const FUNCTION_KEYS: KeyCode[] = [
  "f1", "f2", "f3", "f4", "f5", "f6",
  "f7", "f8", "f9", "f10", "f11", "f12",
];


const rules: KarabinerRules[] = [
  {
    "description": "F-keys with modifier send with fn",
    "manipulators": [
      {
        "type": "basic",
        "from": {
          "key_code": "f6",
          "modifiers": {
            "mandatory": ["shift"],
          }
        },
        "to": [
          {
            "key_code": "f6",
            "modifiers": ["fn", "shift"]
          }
        ]
      },
      {
        "type": "basic",
        "from": {
          "key_code": "f12",
          "modifiers": {
            "mandatory": ["option"],
          }
        },
        "to": [
          {
            "key_code": "f12",
            "modifiers": ["fn", "option"]
          }
        ]
      },
      {
        "type": "basic",
        "from": {
          "key_code": "f8",
          "modifiers": {
            "mandatory": ["option"],
          }
        },
        "to": [
          {
            "key_code": "f8",
            "modifiers": ["fn", "option"]
          }
        ]
      },
    ]
  },
  // Define the Hyper key itself
  {
    "description": "Cmd+Caps Lock to Caps Lock",
    "manipulators": [
      {
        "from": {
          "key_code": "caps_lock",
          "modifiers": {
            "mandatory": [
              "left_command"
            ],
            "optional": [
              "any"
            ]
          }
        },
        "to": [
          {
            "key_code": "caps_lock"
          }
        ],
        "type": "basic"
      }
    ]
  },
  // Windows App (Microsoft's remote desktop client) runs its own Hyper layer on
  // the remote machine via AutoHotkey, keyed off PASSTHROUGH_KEY. While it is
  // frontmost we keep every local Hyper action dormant and hand it a real held
  // PASSTHROUGH_KEY instead, so that it + <letter> travels over RDP untouched.
  //
  // The trick is that the passthrough never sets `hyper`, and every Hyper rule
  // below is conditioned on `hyper` being 1 — so they all stay dormant on their
  // own and the letter passes straight through.
  //
  // Double tapping Caps Lock and holding the second tap runs the local Hyper
  // layer for that one chord instead, e.g. Caps Lock, then Caps Lock + C opens
  // Cursor on the Mac. It lasts exactly as long as the second tap is held, so
  // there is no timer and no mode to get stuck in.
  {
    "description": `Windows App: pass Hyper through as ${PASSTHROUGH_KEY} (double tap Caps Lock for the local Hyper layer)`,
    "manipulators": [
      // Second tap: the base Hyper behaviour, so every Hyper rule below fires
      {
        "type": "basic",
        "from": {
          "key_code": "caps_lock",
          "modifiers": {
            "optional": ["any"]
          }
        },
        "to": [
          {
            "set_variable": {
              "name": "hyper_double_tap",
              "value": 0
            }
          },
          {
            "set_variable": {
              "name": "hyper",
              "value": 1
            }
          }
        ],
        "to_after_key_up": [
          {
            "set_variable": {
              "name": "hyper",
              "value": 0
            }
          }
        ],
        "conditions": [
          {
            "type": "frontmost_application_if",
            "bundle_identifiers": [
              WINDOWS_APP_BUNDLE_ID
            ]
          },
          {
            "type": "variable_if",
            "name": "hyper_double_tap",
            "value": 1
          }
        ]
      },
      // First tap: hold PASSTHROUGH_KEY down and arm the double tap window.
      // Pressing any other key cancels the delayed action, so holding Caps Lock
      // to send a chord to Windows never leaves the window armed.
      //
      // PASSTHROUGH_KEY is a real modifier, so the remote sees Ctrl held down
      // for the whole chord. AutoHotkey suppresses the letter for combos it
      // binds, but an unbound letter lands in the remote app as a plain
      // Ctrl+<letter> — so bind every letter you use, or the ones you miss will
      // fire Windows shortcuts (Ctrl+W, Ctrl+S...).
      {
        "type": "basic",
        "from": {
          "key_code": "caps_lock",
          "modifiers": {
            "optional": ["any"]
          }
        },
        // PASSTHROUGH_KEY is last, so Karabiner holds it down for as long as
        // Caps Lock is held
        "to": [
          {
            "set_variable": {
              "name": "hyper_double_tap",
              "value": 1
            }
          },
          {
            "set_variable": {
              "name": "windows_passthrough",
              "value": 1
            }
          },
          {
            "key_code": PASSTHROUGH_KEY
          }
        ],
        "to_after_key_up": [
          {
            "set_variable": {
              "name": "windows_passthrough",
              "value": 0
            }
          }
        ],
        "to_delayed_action": {
          "to_if_invoked": [
            {
              "set_variable": {
                "name": "hyper_double_tap",
                "value": 0
              }
            }
          ],
          "to_if_canceled": [
            {
              "set_variable": {
                "name": "hyper_double_tap",
                "value": 0
              }
            }
          ]
        },
        "parameters": {
          "basic.to_delayed_action_delay_milliseconds": DOUBLE_TAP_MILLISECONDS
        },
        "conditions": [
          {
            "type": "frontmost_application_if",
            "bundle_identifiers": [
              WINDOWS_APP_BUNDLE_ID
            ]
          }
        ]
      }
    ]
  },
  // Hyper + R + V opens Windows' own clipboard history inside the guest.
  //
  // It cannot be sent as a plain Win+V. PASSTHROUGH_KEY is held down for the
  // whole chord, so everything emitted here reaches the remote with Ctrl
  // already in it. Rather than fight that, lean on it: this sends
  // RCtrl + Shift + V, and AutoHotkey turns that into Win+V on the other side.
  // AutoHotkey's `>^` matches right Ctrl specifically, so an ordinary
  // left-hand Ctrl+Shift+V still behaves normally in remote apps.
  //
  // Has to sit above the Caps Lock + V rule below, which matches the same key
  // on the broader `windows_passthrough` condition and would otherwise win.
  // Outside Windows App nothing changes — Hyper + R + V stays the local
  // Raycast command.
  {
    "description": "Windows App: Hyper + R + V opens the remote clipboard history",
    "manipulators": [
      // R is swallowed rather than forwarded, so it arms the layer instead of
      // reaching the guest as Ctrl+R
      {
        "type": "basic",
        "from": {
          "key_code": "r",
          "modifiers": {
            "optional": ["any"]
          }
        },
        "to": [
          {
            "set_variable": {
              "name": "windows_r_layer",
              "value": 1
            }
          }
        ],
        "to_after_key_up": [
          {
            "set_variable": {
              "name": "windows_r_layer",
              "value": 0
            }
          }
        ],
        "conditions": [
          {
            "type": "frontmost_application_if",
            "bundle_identifiers": [
              WINDOWS_APP_BUNDLE_ID
            ]
          },
          {
            "type": "variable_if",
            "name": "windows_passthrough",
            "value": 1
          }
        ]
      },
      {
        "type": "basic",
        "from": {
          "key_code": "v",
          "modifiers": {
            "optional": ["any"]
          }
        },
        "to": [
          {
            "key_code": "v",
            "modifiers": ["right_shift"]
          }
        ],
        "conditions": [
          {
            "type": "frontmost_application_if",
            "bundle_identifiers": [
              WINDOWS_APP_BUNDLE_ID
            ]
          },
          {
            "type": "variable_if",
            "name": "windows_r_layer",
            "value": 1
          }
        ]
      }
    ]
  },
  // The one local action carved out of the passthrough above, because the thing
  // it does is only ever needed while the remote session is frontmost: Caps Lock
  // + V types the clipboard into the guest, which has no clipboard of its own.
  //
  // Single tap, no double tap dance — the whole point is to fire it right after
  // dictating. The cost is that Caps Lock + V no longer reaches the remote, so
  // the AutoHotkey layer on the other end cannot bind V. Plain Cmd + V still
  // goes over as Ctrl + V, so pasting *within* Windows is untouched.
  {
    "description": "Windows App: Caps Lock + V types the clipboard into the guest",
    "manipulators": [
      {
        "type": "basic",
        "from": {
          "key_code": "v",
          "modifiers": {
            "optional": ["any"]
          }
        },
        "to": open(TYPE_CLIPBOARD_COMMAND).to,
        "conditions": [
          {
            "type": "frontmost_application_if",
            "bundle_identifiers": [
              WINDOWS_APP_BUNDLE_ID
            ]
          },
          {
            "type": "variable_if",
            "name": "windows_passthrough",
            "value": 1
          }
        ]
      }
    ]
  },
  // Without this, `fn_function_keys` below turns F1-F12 into brightness/media
  // keys and the remote session never sees a function key at all — so no
  // Alt+F4, no F2 to rename, no F5 to refresh.
  //
  // Complex modifications run *before* the function key layer, so emitting the
  // plain key would just get swallowed by it on the way out. Emitting it with
  // `fn` added is what makes that layer pass it through untouched, the same
  // trick as the "F-keys with modifier send with fn" rule at the top. Modifiers
  // matched by `optional` ride along on their own, so Option + F4 arrives on
  // the remote as Alt+F4.
  {
    "description": "Windows App: F1-F12 send real function keys",
    "manipulators": FUNCTION_KEYS.map((key_code) => ({
      "type": "basic" as const,
      "from": {
        "key_code": key_code,
        "modifiers": {
          "optional": ["any"]
        }
      },
      "to": [
        {
          "key_code": key_code,
          "modifiers": ["fn"]
        }
      ],
      "conditions": [
        {
          "type": "frontmost_application_if" as const,
          "bundle_identifiers": [
            WINDOWS_APP_BUNDLE_ID
          ]
        }
      ]
    }))
  },
  {
    "manipulators": [
      {
        "description": "Change Caps Lock to Hyper Key, F18 when pressed alone.",
        "from": {
          "key_code": "caps_lock",
          "modifiers": {
            "optional": [
              "any"
            ]
          }
        },
        to: [
          {
            set_variable: {
              name: "hyper",
              value: 1,
            },
          },
        ],
        to_after_key_up: [
          {
            set_variable: {
              name: "hyper",
              value: 0,
            },
          },
        ],
        "to_if_alone": [
          {
            "key_code": "f18"
          }
        ],
        "type": "basic"
      }
    ]
  },
  {
    "description": "Always treat the dictation media key as if it was just F5. Helps to totally disable the dictation popup for keyboards that don't handle the function keys correctly.",
    "manipulators": [
      {
        "from": {
          "consumer_key_code": "dictation",
          "modifiers": {
            "optional": [
              "any"
            ]
          }
        },
        "to": [
          {
            "key_code": "f5"
          }
        ],
        "type": "basic"
      }
    ]
  },
  {
    "description": "ChatGPT: Cmd+Shift+O to Cmd+N",
    "manipulators": [
      {
        "type": "basic",
        "from": {
          "key_code": "o",
          "modifiers": {
            "mandatory": ["command", "shift"]
          }
        },
        "to": [
          {
            "key_code": "n",
            "modifiers": ["command"]
          }
        ],
        "conditions": [
          {
            "type": "frontmost_application_if",
            "bundle_identifiers": [
              "^com\\.openai\\.chat$"
            ]
          }
        ]
      }
    ]
  },
  ...createHyperSubLayers({
    c: app('Zed'),
    // n = "N"otes
    n: app('Craft'),
    // t = "T"ransformer
    t: app("ChatGPT"),
    q: app("iTerm"),
    e: app("Telegram 2"),
    // d: app('IntelliJ IDEA'),
    a: app("Vivaldi"),
    p: app("Adobe Photoshop 2025"),
    x: app("Adobe Photoshop 2025"),
    f: app("Finder"),
    g: app("Claude"),
    l: app("Calendar"),
    v: app("Postman"),
    h: app("Photos"),
    z: app('zoom.us'),
    // m = "M"usic
    m: app("Spotify"),
    k: app("Ableton Live 12 Suite"),
    // b = "B"rowse
    s: {
      d: open("raycast://script-commands/open-in-photoshop"),
      y: open("https://youtube.com"),
      m: open("https://maps.google.com"),
      e: open("https://mail.google.com"),
    },
    r: {
      // po"M"odoro
      m: open("raycast://extensions/asubbotin/pomodoro/pomodoro-control-timer"),
      e: open("raycast://extensions/raycast/navigation/search-menu-items"),
      c: open("raycast://extensions/mooxl/coffee/caffeinate"),
      x: open("raycast://extensions/mooxl/coffee/decaffeinate"),
      s: open("raycast://extensions/raycast/snippets/search-snippets"),
      p: open("raycast://extensions/ewgenius/zed-recent-projects/search"),
      j: open("raycast://extensions/raycast/emoji-symbols/search-emoji-symbols"),
      w: open("raycast://script-commands/windows-setup"),
      o: open("raycast://extensions/stanislau/totp/get-otp"),
      d: open("raycast://extensions/raycast/system/toggle-system-appearance"),
      l: open("raycast://extensions/timothy_boye/open-folders/downloads"),
      b: open("raycast://script-commands/xcode-run"),
      // v = "V"oice: the Wispr Flow dictation lands here
      v: open(TYPE_CLIPBOARD_COMMAND),
      t: open("raycast://script-commands/paste-one-line"),
      h: open("raycast://extensions/Aayush9029/cleanshotx/capture-text"),
    },
    // w = "Window", tapped alone opens the Windows App
    w: {
      __alone: app("Windows App"),
      equal_sign: open("-g raycast://extensions/raycast/window-management/make-larger"),
      hyphen: open("-g raycast://extensions/raycast/window-management/make-smaller"),
      l: open("-g raycast://extensions/raycast/window-management/almost-maximize"),
      m: open("-g raycast://extensions/raycast/window-management/maximize"),
      c: open("-g raycast://extensions/raycast/window-management/center"),
      f: open("-g raycast://extensions/raycast/window-management/toggle-fullscreen"),
    },
    1: {
      to: [
        {
          "key_code": "1",
          "modifiers": ["left_shift", "left_command", "left_control", "left_option"]
        }
      ]
    },
    2: {
      to: [
        {
          "key_code": "2",
          "modifiers": ["left_shift", "left_command", "left_control", "left_option"]
        }
      ]
    },
    3: {
      to: [
        {
          "key_code": "3",
          "modifiers": ["left_shift", "left_command", "left_control", "left_option"]
        }
      ]
    }
    // o = "Open" applications
    // o: {
    //   1: app("1Password"),
    //   g: app("Google Chrome"),
    //   c: app("Notion Calendar"),
    //   v: app("Visual Studio Code"),
    //   d: app("Discord"),
    //   s: app("Slack"),
    //   e: app("Superhuman"),
    //   n: app("Notion"),
    //   t: app("Warp"),
    //   // Open todo list managed via *H*ypersonic
    //   h: open(
    //     "notion://www.notion.so/stellatehq/7b33b924746647499d906c55f89d5026"
    //   ),
    //   z: app("zoom.us"),
    //   // "M"essages
    //   m: app("Texts"),
    //   f: app("Finder"),
    //   r: app("Texts"),
    //   // "i"Message
    //   i: app("Texts"),
    //   p: app("Spotify"),
    //   a: app("iA Presenter"),
    //   // "W"hatsApp has been replaced by Texts
    //   w: open("Texts"),
    //   l: open(
    //     "raycast://extensions/stellate/mxstbr-commands/open-mxs-is-shortlink"
    //   ),
    // },

    // // w = "Window" via rectangle.app
    // w: {
    //   semicolon: {
    //     description: "Window: Hide",
    //     to: [
    //       {
    //         key_code: "h",
    //         modifiers: ["right_command"],
    //       },
    //     ],
    //   },
    //   y: rectangle("previous-display"),
    //   o: rectangle("next-display"),
    //   k: rectangle("top-half"),
    //   j: rectangle("bottom-half"),
    //   h: rectangle("left-half"),
    //   l: rectangle("right-half"),
    //   f: rectangle("maximize"),
    //   u: {
    //     description: "Window: Previous Tab",
    //     to: [
    //       {
    //         key_code: "tab",
    //         modifiers: ["right_control", "right_shift"],
    //       },
    //     ],
    //   },
    //   i: {
    //     description: "Window: Next Tab",
    //     to: [
    //       {
    //         key_code: "tab",
    //         modifiers: ["right_control"],
    //       },
    //     ],
    //   },
    //   n: {
    //     description: "Window: Next Window",
    //     to: [
    //       {
    //         key_code: "grave_accent_and_tilde",
    //         modifiers: ["right_command"],
    //       },
    //     ],
    //   },
    //   b: {
    //     description: "Window: Back",
    //     to: [
    //       {
    //         key_code: "open_bracket",
    //         modifiers: ["right_command"],
    //       },
    //     ],
    //   },
    //   // Note: No literal connection. Both f and n are already taken.
    //   m: {
    //     description: "Window: Forward",
    //     to: [
    //       {
    //         key_code: "close_bracket",
    //         modifiers: ["right_command"],
    //       },
    //     ],
    //   },
    //   d: {
    //     description: "Window: Next display",
    //     to: [
    //       {
    //         key_code: "right_arrow",
    //         modifiers: ["right_control", "right_option", "right_command"],
    //       },
    //     ],
    //   },
    // },

    // // s = "System"
    // s: {
    //   u: {
    //     to: [
    //       {
    //         key_code: "volume_increment",
    //       },
    //     ],
    //   },
    //   j: {
    //     to: [
    //       {
    //         key_code: "volume_decrement",
    //       },
    //     ],
    //   },
    //   i: {
    //     to: [
    //       {
    //         key_code: "display_brightness_increment",
    //       },
    //     ],
    //   },
    //   k: {
    //     to: [
    //       {
    //         key_code: "display_brightness_decrement",
    //       },
    //     ],
    //   },
    //   l: {
    //     to: [
    //       {
    //         key_code: "q",
    //         modifiers: ["right_control", "right_command"],
    //       },
    //     ],
    //   },
    //   p: {
    //     to: [
    //       {
    //         key_code: "play_or_pause",
    //       },
    //     ],
    //   },
    //   semicolon: {
    //     to: [
    //       {
    //         key_code: "fastforward",
    //       },
    //     ],
    //   },
    //   e: {
    //     to: [
    //       {
    //         // Emoji picker
    //         key_code: "spacebar",
    //         modifiers: ["right_control", "right_command"],
    //       },
    //     ],
    //   },
    //   // Turn on Elgato KeyLight
    //   y: {
    //     to: [
    //       {
    //         shell_command: `curl -H 'Content-Type: application/json' --request PUT --data '{ "numberOfLights": 1, "lights": [ { "on": 1, "brightness": 100, "temperature": 215 } ] }' http://192.168.8.84:9123/elgato/lights`,
    //       },
    //     ],
    //   },
    //   h: {
    //     to: [
    //       {
    //         shell_command: `curl -H 'Content-Type: application/json' --request PUT --data '{ "numberOfLights": 1, "lights": [ { "on": 0, "brightness": 100, "temperature": 215 } ] }' http://192.168.8.84:9123/elgato/lights`,
    //       },
    //     ],
    //   },
    //   // "D"o not disturb toggle
    //   d: open(`raycast://extensions/yakitrak/do-not-disturb/toggle`),
    // },

    // // v = "moVe" which isn't "m" because we want it to be on the left hand
    // // so that hjkl work like they do in vim
    // v: {
    //   h: {
    //     to: [{ key_code: "left_arrow" }],
    //   },
    //   j: {
    //     to: [{ key_code: "down_arrow" }],
    //   },
    //   k: {
    //     to: [{ key_code: "up_arrow" }],
    //   },
    //   l: {
    //     to: [{ key_code: "right_arrow" }],
    //   },
    //   // Magicmove via homerow.app
    //   m: {
    //     to: [{ key_code: "f", modifiers: ["right_control"] }],
    //   },
    //   // Scroll mode via homerow.app
    //   s: {
    //     to: [{ key_code: "j", modifiers: ["right_control"] }],
    //   },
    //   d: {
    //     to: [{ key_code: "d", modifiers: ["right_shift", "right_command"] }],
    //   },
    //   u: {
    //     to: [{ key_code: "page_down" }],
    //   },
    //   i: {
    //     to: [{ key_code: "page_up" }],
    //   },
    // },

    // // c = Musi*c* which isn't "m" because we want it to be on the left hand
    // c: {
    //   p: {
    //     to: [{ key_code: "play_or_pause" }],
    //   },
    //   n: {
    //     to: [{ key_code: "fastforward" }],
    //   },
    //   b: {
    //     to: [{ key_code: "rewind" }],
    //   },
    // },

    // // r = "Raycast"
    // r: {
    //   n: open("raycast://script-commands/dismiss-notifications"),
    //   l: open(
    //     "raycast://extensions/stellate/mxstbr-commands/create-mxs-is-shortlink"
    //   ),
    //   e: open(
    //     "raycast://extensions/raycast/emoji-symbols/search-emoji-symbols"
    //   ),
    //   c: open("raycast://extensions/raycast/system/open-camera"),
    //   p: open("raycast://extensions/raycast/raycast/confetti"),
    //   a: open("raycast://extensions/raycast/raycast-ai/ai-chat"),
    //   s: open("raycast://extensions/peduarte/silent-mention/index"),
    //   h: open(
    //     "raycast://extensions/raycast/clipboard-history/clipboard-history"
    //   ),
    //   1: open(
    //     "raycast://extensions/VladCuciureanu/toothpick/connect-favorite-device-1"
    //   ),
    //   2: open(
    //     "raycast://extensions/VladCuciureanu/toothpick/connect-favorite-device-2"
    //   ),
    // },
  }),
];

fs.writeFileSync(
  "karabiner.json",
  JSON.stringify(
    {
      "global": {
        "ask_for_confirmation_before_quitting": true,
        "check_for_updates_on_startup": true,
        "show_in_menu_bar": false,
        "show_profile_name_in_menu_bar": false,
        "unsafe_ui": false
      },
      "profiles": [
        {
          "complex_modifications": {
            "parameters": {
              "basic.simultaneous_threshold_milliseconds": 50,
              "basic.to_delayed_action_delay_milliseconds": 500,
              "basic.to_if_alone_timeout_milliseconds": 1000,
              "basic.to_if_held_down_threshold_milliseconds": 500,
              "mouse_motion_to_scroll.speed": 100
            },
            "rules": rules
          },
          "devices": [
            {
              "disable_built_in_keyboard_if_exists": false,
              "fn_function_keys": [],
              "game_pad_swap_sticks": false,
              "identifiers": {
                "is_game_pad": false,
                "is_keyboard": true,
                "is_pointing_device": false,
                "product_id": 0,
                "vendor_id": 0
              },
              "ignore": false,
              "manipulate_caps_lock_led": true,
              "mouse_flip_horizontal_wheel": false,
              "mouse_flip_vertical_wheel": false,
              "mouse_flip_x": false,
              "mouse_flip_y": false,
              "mouse_swap_wheels": false,
              "mouse_swap_xy": false,
              "simple_modifications": [],
              "treat_as_built_in_keyboard": false
            },
            {
              "disable_built_in_keyboard_if_exists": false,
              "fn_function_keys": [],
              "game_pad_swap_sticks": false,
              "identifiers": {
                "is_game_pad": false,
                "is_keyboard": false,
                "is_pointing_device": true,
                "product_id": 0,
                "vendor_id": 0
              },
              "ignore": true,
              "manipulate_caps_lock_led": false,
              "mouse_flip_horizontal_wheel": false,
              "mouse_flip_vertical_wheel": false,
              "mouse_flip_x": false,
              "mouse_flip_y": false,
              "mouse_swap_wheels": false,
              "mouse_swap_xy": false,
              "simple_modifications": [],
              "treat_as_built_in_keyboard": false
            },
            {
              "disable_built_in_keyboard_if_exists": false,
              "fn_function_keys": [],
              "game_pad_swap_sticks": false,
              "identifiers": {
                "is_game_pad": false,
                "is_keyboard": true,
                "is_pointing_device": false,
                "product_id": 591,
                "vendor_id": 1452
              },
              "ignore": false,
              "manipulate_caps_lock_led": true,
              "mouse_flip_horizontal_wheel": false,
              "mouse_flip_vertical_wheel": false,
              "mouse_flip_x": false,
              "mouse_flip_y": false,
              "mouse_swap_wheels": false,
              "mouse_swap_xy": false,
              "simple_modifications": [],
              "treat_as_built_in_keyboard": false
            },
            {
              "disable_built_in_keyboard_if_exists": false,
              "fn_function_keys": [],
              "game_pad_swap_sticks": false,
              "identifiers": {
                "is_game_pad": false,
                "is_keyboard": true,
                "is_pointing_device": false,
                "product_id": 50504,
                "vendor_id": 1133
              },
              "ignore": false,
              "manipulate_caps_lock_led": true,
              "mouse_flip_horizontal_wheel": false,
              "mouse_flip_vertical_wheel": false,
              "mouse_flip_x": false,
              "mouse_flip_y": false,
              "mouse_swap_wheels": false,
              "mouse_swap_xy": false,
              "simple_modifications": [],
              "treat_as_built_in_keyboard": false
            },
            {
              "disable_built_in_keyboard_if_exists": false,
              "fn_function_keys": [],
              "game_pad_swap_sticks": false,
              "identifiers": {
                "is_game_pad": false,
                "is_keyboard": false,
                "is_pointing_device": true,
                "product_id": 50504,
                "vendor_id": 1133
              },
              "ignore": true,
              "manipulate_caps_lock_led": false,
              "mouse_flip_horizontal_wheel": false,
              "mouse_flip_vertical_wheel": false,
              "mouse_flip_x": false,
              "mouse_flip_y": false,
              "mouse_swap_wheels": false,
              "mouse_swap_xy": false,
              "simple_modifications": [],
              "treat_as_built_in_keyboard": false
            }
          ],
          "fn_function_keys": [
            {
              "from": {
                "key_code": "f1"
              },
              "to": [
                {
                  "consumer_key_code": "display_brightness_decrement"
                }
              ]
            },
            {
              "from": {
                "key_code": "f2"
              },
              "to": [
                {
                  "consumer_key_code": "display_brightness_increment"
                }
              ]
            },
            {
              "from": {
                "key_code": "f3"
              },
              "to": [
                {
                  "apple_vendor_keyboard_key_code": "mission_control"
                }
              ]
            },
            {
              "from": {
                "key_code": "f4"
              },
              "to": [
                {
                  "apple_vendor_keyboard_key_code": "launchpad"
                }
              ]
            },
            {
              "from": {
                "key_code": "f5"
              },
              "to": [
                {
                  "key_code": "f5"
                }
              ]
            },
            {
              "from": {
                "key_code": "f6"
              },
              "to": [
                {
                  "key_code": "f6"
                }
              ]
            },
            {
              "from": {
                "key_code": "f7"
              },
              "to": [
                {
                  "consumer_key_code": "rewind"
                }
              ]
            },
            {
              "from": {
                "key_code": "f8"
              },
              "to": [
                {
                  "consumer_key_code": "play_or_pause"
                }
              ]
            },
            {
              "from": {
                "key_code": "f9"
              },
              "to": [
                {
                  "consumer_key_code": "fast_forward"
                }
              ]
            },
            {
              "from": {
                "key_code": "f10"
              },
              "to": [
                {
                  "consumer_key_code": "mute"
                }
              ]
            },
            {
              "from": {
                "key_code": "f11"
              },
              "to": [
                {
                  "consumer_key_code": "volume_decrement"
                }
              ]
            },
            {
              "from": {
                "key_code": "f12"
              },
              "to": [
                {
                  "consumer_key_code": "volume_increment"
                }
              ]
            }
          ],
          "name": "Default profile",
          "parameters": {
            "delay_milliseconds_before_open_device": 1000
          },
          "selected": true,
          "simple_modifications": [
            {
              "from": {
                "key_code": "insert"
              },
              "to": [
                {
                  "key_code": "f19"
                }
              ]
            },
            {
              "from": {
                "key_code": "non_us_backslash"
              },
              "to": [
                {
                  "key_code": "grave_accent_and_tilde"
                }
              ]
            }
          ],
          "virtual_hid_keyboard": {
            "country_code": 0,
            "indicate_sticky_modifier_keys_state": true,
            "mouse_key_xy_scale": 100,
            "keyboard_type_v2": "ansi"
          }
        }
      ]
    },
    null,
    2
  )
);
