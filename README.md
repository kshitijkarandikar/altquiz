# AltQuiz

A live quiz for the living room. The laptop runs a small server and shows the host screen, which you cast to the TV with `tv-cast`. Players scan the QR code on the TV and answer on their phones.

## Start and stop

```sh
altquiz/scripts/start.sh    # starts the server in the background and opens the host screen in Chrome
altquiz/scripts/stop.sh     # stops it
```

`start.sh` installs the packages the first time, writes its output to `server.log`, and does nothing if the server is already running. Add `--no-open` to skip opening Chrome. You can also run it in the foreground with `npm start` (stop with Ctrl+C).

The server prints three addresses:

- Host screen: `http://localhost:3000/host/` (open this on the laptop, then cast the tab)
- Quiz editor: `http://localhost:3000/editor/`
- Player address: `http://<laptop IP>:3000/` (this is what the QR code points to)

Phones must be on the same wifi as the laptop. The first time, macOS may ask whether `node` can accept incoming connections: click Allow, or phones cannot connect.

The wifi does not need internet access: fonts, avatars and scripts all come from the laptop. If a phone loses the connection while joining or answering, it sends the join or answer again by itself. Tested with 25 simulated phones joining at the same moment; the limit is 100 players (`MAX_PLAYERS` in `server.js`).

Use `PORT=4000 scripts/start.sh` for another port. If the QR code shows the wrong IP address (for example with a VPN on), set it yourself: `HOST_IP=192.168.2.18 scripts/start.sh`.

## Playing over the internet

`node scripts/start-online.js` (on Windows: `scripts/start-online-windows.cmd`) starts the server with a temporary public `https://` link from a free Cloudflare quick tunnel, and the QR code uses that link. It needs [cloudflared](https://github.com/cloudflare/cloudflared/releases), either installed or saved as `tools/cloudflared.exe`. The link changes on every start.

Through the link only the player page works. The host screen, editor and API stay limited to the laptop. There is no password: anyone with the link can join. Do not point a tunnel at the normal port (3000); the script uses a separate one (3001) that never gets host access.

## Running a game

1. Open the host screen in Chrome and cast that tab to the TV with tv-cast (tab sharing includes the tab's sound).
2. Pick a quiz. The lobby shows the QR code and everyone who joins.
3. Players pick a name and build an avatar: first a style, then its parts (see Avatars below).
4. Press Space (or the button at the bottom right) to move on. The flow per question is: get ready (3 s), question with timer, answer reveal with a bar chart, top 5. After the last question comes the podium.

A question ends early when every connected player has answered. Click a player in the lobby to remove them.

Host keys: Space, Enter or Right arrow = next step, M = sound on or off, F = full screen, H = hide the control buttons (they are visible on the TV too).

## Scoring

A correct answer is worth 1000 points when given instantly, dropping in a straight line to 500 points at the last moment. A wrong answer or no answer scores 0. The server times every answer, so phone clocks do not matter.

## Players

- **Reconnect:** each phone keeps a token in the browser. If the phone locks or the page reloads, it rejoins as the same player with the same score.
- **Late join:** players can join at any time and start from 0 points. If a question is open, they can still answer it.
- **Phone view:** the phone only shows the colored shape buttons, the question and options are on the TV.

## Quiz files

Quizzes are JSON files in `quizzes/`. The file name (without `.json`) is the quiz id. Write them by hand or use the editor.

```json
{
  "title": "General Knowledge Warm-up",
  "questions": [
    {
      "question": "Which planet is known as the Red Planet?",
      "options": ["Venus", "Mars", "Jupiter", "Saturn"],
      "correct": 1,
      "time": 20,
      "image": "images/planets.svg"
    }
  ]
}
```

- `options`: 2 or 4 answers.
- `correct`: the position of the right option, counting from 0.
- `time`: seconds to answer, 5 to 240.
- `image` (optional): shown on the TV during the question. It can be a path relative to `quizzes/` (the editor's upload button saves images to `quizzes/images/`), an absolute path on the laptop (also `~/...`), or an `https://` URL. URLs need internet on the laptop.

## Avatars

Players first pick a style, then change its parts (eyes, hair, mouth, colors and so on, depending on the style). The dice button gives a random look in the current style.

- **Blobs** are drawn by this app (`public/shared/avatar.js`).
- The other 16 styles come from [DiceBear](https://www.dicebear.com) (MIT licensed code, installed with npm, works offline). The server draws them as SVG at `/avatar/<style>.svg` (`avatars.js`). To add or remove a style, edit `STYLE_LIST` in `avatars.js`.

The art has its own licenses. Several are CC BY 4.0, which asks for credit to the artist: the phone shows the credit for the chosen style under the avatar builder.

| Style | Art | Artist | License |
| --- | --- | --- | --- |
| Robots | [Bottts](https://bottts.com/) | Pablo Stanley | [Free for personal and commercial use](https://bottts.com/) |
| Emoji | [Fun Emoji Set](https://www.figma.com/community/file/968125295144990435) | Davis Uche | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| Thumbs | [Thumbs](https://www.dicebear.com) | DiceBear | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) |
| Pixel | [Pixel Art](https://www.figma.com/community/file/1198754108850888330) | DiceBear | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) |
| Adventurer | [Adventurer](https://www.figma.com/community/file/1184595184137881796) | Lisa Wischofsky | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| Big smile | [Custom Avatar](https://www.figma.com/community/file/881358461963645496) | Ashley Seo | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| Cartoon | [Avataaars](https://avataaars.com/) | Pablo Stanley | [Free for personal and commercial use](https://avataaars.com/) |
| Toon | [ToonHead](https://www.figma.com/community/file/1589627891082866389) | Johan Melin | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| Mini | [Miniavs - Free Avatar Creator](https://www.figma.com/community/file/923211396597067458) | Webpixels | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| Personas | [Personas by Draftbit](https://personas.draftbit.com/) | Draftbit - draftbit.com | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| Sketch | [Avatar Illustration System](https://www.figma.com/community/file/829741575478342595) | Micah Lanier | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| Big ears | [Face Generator](https://www.figma.com/community/file/986078800058673824) | The Visual Team | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| Dylan | [Dylan! The Avatar Generator](https://www.figma.com/community/file/1356575240759683500) | Natalia Spivak | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| Peeps | [Open Peeps](https://www.openpeeps.com/) | Pablo Stanley | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) |
| Doodles | [Croodles - Doodle your face](https://www.figma.com/community/file/966199982810283152) | vijay verma | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| Lorelei | [Lorelei](https://www.figma.com/community/file/1198749693280469639) | Lisa Wischofsky | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) |

## Sound

All sound is made in the browser (no audio files): lobby music, question music, countdown ticks, reveal sounds, a drum roll and a fanfare for the podium. Browsers only play sound after a click or key press on the page, so click the host screen once (picking the quiz counts).

## Security

The host screen, editor and API only answer requests from the laptop itself. Phones only get the player page. There are no passwords, so only run this on a network you trust.

## Files

| Path | What it does |
| --- | --- |
| `scripts/start.sh`, `scripts/stop.sh` | Start the server in the background, stop it |
| `server.js` | Express and socket.io server, game state, scoring, quiz file API |
| `avatars.js` | DiceBear avatar styles: which styles and parts players can pick, SVG drawing |
| `public/host/` | Host screen (cast to the TV) and the Web Audio sounds |
| `public/player/` | Phone page: join, avatar builder, answer buttons, results |
| `public/editor/` | Quiz editor |
| `public/shared/` | Blob avatars, avatar HTML helper and answer shapes, used by all pages |
| `quizzes/` | Quiz JSON files and images |
