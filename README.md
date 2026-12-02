# Bad Company

*Good friends. Terrible answers.*

A Cards Against Humanity–style party game you can play on your phones from a GitHub Pages link. One person hosts, everyone else joins with a link or QR code, and the game keeps score for you.

- No server or account needed. The host's browser runs the game, and players connect to it directly (WebRTC via [PeerJS](https://peerjs.com)).
- There's no player limit. People can join before the game starts or partway through.
- There's a **game board**. The Czar awards 🥇🥈🥉 places, points move your piece, special spaces mess with everyone, and the first to reach the finish wins.
- If someone's phone sleeps or they refresh, they reconnect automatically with their hand and points.
- If the host refreshes, the game is restored from their browser.
- **English deck:** 695 white and 216 black cards, plus name cards. **Spanish deck:** 157 white and 62 black cards. The host can add custom cards in the lobby.
- Four vulgarity levels, from Family friendly to Filthy.
- English and Spanish interface. Each phone can pick its own language.

---

## Put it on GitHub Pages (about 2 minutes)

1. Create a new **public** repository on GitHub (for example `bad-company`).
2. Upload everything in this folder to the repo's root: `index.html`, `css/`, `js/`, `README.md` and `.nojekyll`.
   - On the GitHub site, use **Add file → Upload files** and drag the folder contents in.
   - Or, from a terminal:
     ```bash
     git init && git add . && git commit -m "Bad Company"
     git branch -M main
     git remote add origin https://github.com/YOUR-NAME/bad-company.git
     git push -u origin main
     ```
3. In the repo, go to **Settings → Pages**. Under **Build and deployment**, choose **Deploy from a branch**, then branch **main**, folder **/ (root)**, then **Save**.
4. After a minute or so your game is live at `https://YOUR-NAME.github.io/bad-company/`.

## How to play

1. On a **laptop** connected to your TV (HDMI cable or casting), open the link and tap **Start a new game**. That screen becomes the TV. It shows a QR code, the room code, the board and the scores.
2. **Everyone else:** scan the QR code on the TV (or open the link and type the code), enter a name, and tap **Join**.
3. When at least 3 people are in, tap **Start game**, either on the laptop or on the phone of the first person who joined (they get host controls).
4. **Keep the laptop's game screen open.** That screen runs the game, and if it goes to sleep the game pauses until it's back.

Latecomers can join any time with the same link or the QR code in the ☰ menu. They're dealt 10 cards and join the Card Czar rotation.

## Playing with a TV

You can show the game on a TV while everyone plays on their phones.

1. On a **laptop** (or a smart TV's web browser), open the game link and tap **📺 Start a game on this screen as the TV**.
2. Put that screen on the TV:
   - **Chromecast / Google TV:** in Chrome, click **⋮ → Cast…**, pick your TV, and under **Sources** choose **Cast tab**.
   - **Apple TV:** on a Mac, use **Screen Mirroring** in Control Center.
   - **Any TV:** plug the laptop in with an HDMI cable.
   - Press **F11** (or **Ctrl+Cmd+F** on a Mac) for full screen.
3. Everyone scans the QR code on the TV to join on their phone.

The TV shows the big QR code, the black card, who has played, the answers and the scoreboard. When the laptop is running the game, nobody's hand is on it, and the first player to join gets host controls on their phone. You can also start, skip and go to the next round from the laptop.

**One answer at a time:** once everyone has played, the Card Czar taps **Reveal** on their phone. Each answer flips over on the TV and is shown inside the black card, so the Czar can read it out. After the last one, the Czar picks a winner. The host can turn this off in the lobby settings.

**Already playing on phones?** Open the ☰ menu, copy the **Put it on a TV** link, and open it on the laptop or TV. It joins as a viewer and isn't counted as a player.

## The board

Everyone starts in 🛋️ **Mom's Basement**. The first player to reach 👑 **Peak Horrible** wins. Landing on a special space (by moving forward) triggers it:

| Space | What happens |
|---|---|
| 🚀 Bad Influence | Jump ahead 2 |
| 🍌 Walk of Shame | Slide back 2 |
| 🦝 Petty Theft | Steal 1 space from the leader |
| 🔀 Plot Twist | Swap places with the player just ahead of you |
| 🔥 Group Roast | Everyone ahead of you goes back 1 |
| 🔄 Fresh Start | Get a brand-new hand |

The special spaces are shuffled into new spots every game. On the TV, the board sits beside the cards and you can watch the pieces move. On phones, it shows after each round, or tap **Board** at the top.

People who join mid-game start level with whoever is in last place.

## Settings (host, in the lobby)

The host can change only three things:

- **How dirty?**
  - 👶 Family friendly
  - 😏 Cheeky
  - 🌶️ Spicy (the default)
  - 🔥 Filthy

  Each level includes all the milder cards too.
- **Card language:** English or Español.
- **Players' names on cards:** Off, A sprinkle or Lots.

Everything else is a fixed rule:

- **Board length:** set automatically for the number of players, so a game runs about 12 rounds.
  - 13 spaces for 3 players
  - 20 for 4
  - 18 for 5
  - 16 for 6
  - 14 for 7–8
  - 12 for 9–10
  - 11 for 11 or more
- **Special spaces:** always on.
- **Reveals:** the Czar always reveals answers one at a time.
- **One answer per black card:** there are no Pick 2 / Pick 3 cards.
- **Crowd vote:** 15 seconds after every round. The crowd favorite earns a ⭐ (ties all earn one). **A ⭐ can be spent to swap up to 3 cards in your hand.** Tap "Use a star" while cards are being played.
- **Sound effects:** answers with certain words make a sound when revealed.
  - Fart, burp, toilet, kiss, wolf-whistle (sexy/naked)
  - Explosion, police siren, cash register, dog bark, bees
  - Goose/clown honk, snore, boing, rimshot (jokes), sad trombone (death, crying)

  If a TV screen is in the game, only the TV plays sounds. Otherwise the Card Czar's phone does. To add trigger words, edit the list at the top of `js/sounds.js`.

**Sit out for a new hand:** any player can tap "Hate your hand? Sit out this round". They skip playing that round and get 10 brand-new cards.

**Language:** each phone picks its own interface language (top of the home screen, or the ☰ menu). The host picks the card language. To add another language, translate the list in `js/i18n.js` and add a deck file like `js/cards_es.js`.

## Personalized cards

Players' names get mixed into the deck. Some white cards will mention someone else at the table ("Sean's browser history."), and some black cards will too ("What is Sean hiding in the basement? _"). You never get a white card with your own name on it. People who join mid-game are added to the mix.

The host sets this in the lobby under **Players' names on cards**:
- **Off**
- **A sprinkle** (the default): about 1 in 10 white cards and 1 in 5 black cards
- **Lots**

To write your own, add them to the `personalWhite` / `personalBlack` lists in `js/cards.js`. Use `{name}` for a player's name, or `{name2}` for a second, different player.

## Rules (standard)

- Everyone holds 10 white cards.
- Each round, one player is the **Card Czar**. The Czar reads the black card out loud and doesn't play.
- Everyone else plays one white card.
- Once everyone has played, the Czar reveals the answers one at a time (no names) and reads each one out.
- The Czar ranks the answers, and each place moves that player's piece:
  - 🥇 1st place: 3 spaces
  - 🥈 2nd place: 2 spaces
  - 🥉 3rd place: 1 space

  With only two answers (like a 3-player game), it's 🥇 2 and 🥈 1.
- Hands refill to 10 and the Czar role passes to the next player.
- The first piece to reach 👑 Peak Horrible, the finish, wins.


**Host controls:**
- **Stop waiting — judge now** if someone has wandered off.
- **Skip round** if the Czar is asleep. Played cards go back to their owners.
- **Remove a player** with the × next to their name.
- **End game** to finish early. The leader wins.
- If the Czar goes offline during judging, the host can pick for them.
- Before anyone plays, the Czar can swap a black card they don't like.

## Adding cards

- Edit `js/cards.js` (English) or `js/cards_es.js` (Spanish). Cards are grouped by level (1 Family, 2 Cheeky, 3 Spicy, 4 Filthy). White cards are plain strings. Black cards use a single `_` for the blank. Every card takes exactly one answer.

The official Cards Against Humanity card text is released under a Creative Commons BY-NC-SA 2.0 license (non-commercial, with attribution). If you paste it in, keep the repo non-commercial and credit them.

## Renaming the game

Change `GAME_NAME` at the top of `js/app.js` and the `<title>` in `index.html`.

## Developer tools

While you're testing, the screen that starts the game (the TV/laptop) shows a 🛠 **Dev** button in the bottom-left corner. Players' phones never see it. To remove the dev tools when you're done, open `js/app.js`, find `const DEV = true;` and change it to `const DEV = false;`.

- **Bot players:** add 1, 3 or 8 bots (🤖 Karen, Chad, Gary…) or remove them all. Bots play cards, judge as Card Czar, rank answers and vote by themselves.
- **Speed:** slow, normal, fast or instant. You can also turn auto-play off and press **Bots act now** to step through a round.
- **End vote timer:** skip the crowd-vote countdown.
- **Move a piece:** pick any player and move them −1, +1, +3 or straight to the finish. Use it to test special spaces and the end screen.

Bots live in the host's browser and count as real players, so the board length, name cards, scoring and stars all react to them.

## Good to know

- **Connectivity:** people on the same Wi-Fi almost always connect fine. Players on cellular data usually work too. On some very strict networks (some corporate Wi-Fi, a few mobile carriers) a direct connection can't be made, and that player will see "Reconnecting…". Moving to the shared Wi-Fi fixes it.
- Matchmaking uses PeerJS's free public server. To use your own, run [peerjs-server](https://github.com/peers/peerjs-server) and add `?peerserver=yourhost:port` to the link.
- **Testing on one computer:** run `python3 -m http.server 8080` in this folder, then open `http://localhost:8080/?transport=local` in several tabs. That mode connects tabs inside one browser without any network, and each tab is its own player.
- Game rules are tested in `tests/engine.test.js`. Run it with `node tests/engine.test.js`.

## Credits

Inspired by Cards Against Humanity, which isn't affiliated with this project. Uses [PeerJS](https://github.com/peers/peerjs) (MIT) and [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) (MIT).
