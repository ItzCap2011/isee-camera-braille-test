# iSee Tactile Reader

Use **Scan a photo** to try real printed text. The website recognises English
print and displays it in an on-screen row of 28 six-dot Braille cells. The
original preset scans, Braille lessons, read-aloud controls, and 3D model are
also available.

## v1.3 · Reader orientation and speech

The **User side** 3D view shows the section arrows closest to the reader.
Read-aloud playback runs at half the browser's default speech rate. The
glasses selector and website no longer show product pricing.

## v1.2 · Live camera scanning

1. On the HTTPS website select **Live scan** and allow camera access. On a
   computer the video is on the left and the numbered log is on the right.
   On a narrow phone the log sits below the video.
2. Hold the camera steady until the lines appear. Move down the page slowly,
   keeping one or two complete lines in view so the reader can match them.
   Each scan uses automatic reading order. Check the log for missed or
   repeated text when the view changes, especially on complex pages.
3. **Stop camera** freezes the log and releases the camera. **Start camera**
   continues in the same log. Use **Copy** for plain text, or **Read in Braille**
   to send a snapshot of the log to line, word and speech controls.
4. **Close** and leaving the tab stop the camera. The original log stays in the
   tab until **Clear** or reload. **Clear output** removes the separate copy sent
   to the Braille reader. Frames are processed locally and never uploaded.

## Try the photo reader

1. Open the site and select **Scan a photo**.
2. On a phone, select **Take photo** to open the camera on supported browsers.
   On a laptop with a webcam, allow camera access, frame the page and press
   **Capture and read**. The camera turns off after capture or cancellation.
   Use **Choose image** to pick an existing photo on a phone or computer.
   Take a close, upright photo of one page, menu or sign in even lighting.
3. Wait for the number of recognised lines. The reader may scan the same photo
   again if it finds uneven lighting or unclear text. Expand **Recognised text** to review
   the reading order. **Across rows** keeps labels and prices together when
   they share a row. **Left column, then right** is useful for multi-column
   print. The layout selector uses the text already recognised.
4. Select **Go to Braille output** and choose **Line** or **Word**.
   Use **Previous** and **Next** to move one line or word at a time. If a line
   needs more than 28 cells, use **Next cells** to continue that line. Select
   **Play** to hear the current text if your browser has a voice available.
5. Select **Clear photo** to remove the source image and recognised text.

Printed English works best. Blur, handwriting, decorative type, curved pages
and complex layouts can reduce accuracy. The photo reader needs a modern
browser. If your browser cannot decode a photo format, try JPG or PNG.

## Try the ZIP on your Mac

For a quick preview, open `index.html` in Chrome with an internet connection.
Opening it as a local file loads the reading libraries from jsDelivr. Use the
local server below for the bundled model and libraries, or publish on Pages.

1. Unzip it and open Terminal in the extracted folder that contains
   `index.html` and `reading-engine`.
2. Run:

   ```sh
   python3 -m http.server 8000 --bind 127.0.0.1
   ```

3. Open <http://127.0.0.1:8000> on that Mac. Press Control+C in Terminal
   when you finish.

## Publish through GitHub Pages

Place the extracted files at the publishing root of your repository. Keep the
`reading-engine/` folder intact. In GitHub, open **Settings → Pages**
and select **Deploy from a branch**, then choose your branch and its root
folder. Open the Pages link on your phone and run one real photo before sharing.
[GitHub Pages publishing guide](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)

The ZIP includes the existing iSee model and animated demo files so those
links continue to work. The editable website code is in `source/`.

## What the AI actually does

- **Photo preparation.** The reader estimates the direction and tilt of printed
  lines and straightens them. It enlarges small images, adjusts for uneven
  lighting and can reverse light text on a dark background.
- **Recognition.** Tesseract.js 7 runs a pre-trained English LSTM model in a
  browser worker and returns recognised text with its position on the page.
  On difficult photos, the reader compares up to three passes using word
  confidence and the amount of legible text. It keeps one complete result and
  flags uncertain readings. A missed word can still escape detection.
- **Reading order.** iSee uses those positions to group text on a shared
  baseline, identify a vertical gutter when present, and read columns in order.
  Readers can choose a layout when the automatic result is ambiguous.
- **Reading.** Liblouis translates the ordered text using its uncontracted
  Unified English Braille table. iSee fits the translated cells into the
  simulated row and handles line and word navigation.

The hosted site serves the model and libraries with the rest of the website.
It processes the photo on the device. The photo and recognised text are kept
in the current tab until cleared, replaced, or reloaded. Read-aloud audio uses
your browser’s speech service, which may use a network connection. The 3D
display represents the planned hardware.

For a ForgeHacks walkthrough, start with a real photo, show the ordered text,
then switch from **Line** to **Word** in the Braille output. In the written
submission, describe the real-photo model integration and how the ordered
results reach the existing reader controls. Attribute the pre-trained model
to Tesseract.

## Rebuild

With Node.js installed, run these commands from the extracted folder:

```sh
cd source
npm ci --legacy-peer-deps
node src/build.mjs ..
```

The build replaces `index.html` and refreshes `reading-engine/` in the website
folder.

On a Mac with Google Chrome installed, run the browser test from `source/`
after rebuilding:

```sh
node src/check-photo.mjs ..
node src/check-live.mjs ..
node src/check-accuracy.mjs ..
```

The live test uses a simulated camera with changing printed lines and the
real English recogniser. It checks overlap, repeated frames, camera shutdown,
copy, Braille navigation, phone layout and permission errors.
The photo test scans generated book, two-column and menu images through the real
OCR engine. It also checks a virtual webcam, camera shutoff and denied camera
permission. The accuracy check generates 20 JPEGs with known English text.
It tests rotation, small type, shadows, glare, dark backgrounds and other
conditions. It compares the text with spaces between lines and counts edits,
including case, numbers and punctuation. These synthetic examples help catch
regressions. Results on real cameras depend on light, focus and page layout.
Try a physical phone camera in your demo lighting before recording.

## Libraries and sources

- [Tesseract.js 7.0.0 source](https://github.com/naptha/tesseract.js/tree/v7.0.0)
- [Tesseract English language data, JavaScript package](https://www.npmjs.com/package/@tesseract.js-data/eng/v/1.0.0)
- [Liblouis source and tables](https://github.com/liblouis/liblouis)
- [native-liblouis web build and build instructions](https://github.com/hen1227/native-liblouis)
- [International Council on English Braille](https://iceb.org/publications/ueb/)

Runtime licence notices are in `reading-engine/`. The static libraries in that
folder can be replaced independently of the site build. The original simulator
licences are listed in `third-party-licenses.txt`.
