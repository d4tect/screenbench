# ScreenBench

Try BeamNG.drive car screens in your browser, without opening the game.

**[Open ScreenBench](https://d4tect.github.io/screenbench/)**

Drop in a car mod and its dash and infotainment screens load up. ScreenBench runs the mod's own Lua with a fake car behind it, so menus can respond the way they do in game.

## How to use it

1. Open the link above in Chrome or Edge on a PC.
2. Drop in a car mod zip. A zip with more zips inside it is fine.
3. Pick a screen from the tabs and start clicking.

Your files stay on your PC. Nothing is uploaded.

**Only load mods you trust.** Their code runs in the page.

## What you can do

- Tap the touchscreen, or use the controller knob, arrow keys and Enter
- Change speed, revs, gear, drive mode, lights, fuel and temperatures
- Press the car's own buttons, which are read from the mod
- See errors, missing files and live values at the bottom of the page

## If something isn't right

| Problem | Try this |
| --- | --- |
| Taps land in the wrong place | Open "Touch zones", tick "Show touch zones" and line them up with the sliders |
| A screen is blank | Look under "Problems" for missing files |
| It needs BeamNG's own files | Add the zip with "Load more files" |

## What doesn't work

- Cameras and parking sensors, because they need the 3D world
- Real music. It shows three made-up songs with no sound
- Some mods. This is an early version and has mostly been tested with one car

## Editing a screen

Click "Choose folder" and pick an unpacked mod. The screen should reload when you save a file. This part is new and hasn't been tested much.

## Running it yourself

Browsers block this kind of page if you double-click `index.html`, so it needs a small web server. With Python installed, run this in the project folder:

```
python -m http.server
```

Then open http://localhost:8000.

## Licence

MIT, see [LICENSE](LICENSE). The bundled libraries have their own notices in [vendor/LICENSES.txt](vendor/LICENSES.txt).

ScreenBench is a fan project and isn't connected to BeamNG. No mods or game files are included, so please don't add any to this repo.
