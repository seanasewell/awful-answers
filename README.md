# Bad Company

*Good friends. Terrible answers.*

A Cards Against Humanity–style party game you can play on your phones from a GitHub Pages link. One person hosts, everyone else joins with a link or QR code, and the game keeps score for you.

- No server or account needed. The host's browser runs the game, and players connect to it directly (WebRTC via [PeerJS](https://peerjs.com)).
- There's no player limit. People can join before the game starts or partway through.
- The Judge awards 🥇🥈🥉 places each round (3, 2 and 1 points), and the first to the points to win (12 by default) wins.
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

1. On a **laptop** connected to your TV (HDMI cable or casting), open the link and tap **Start a new game**. That screen becomes the TV, with a QR code and the scores. The laptop just runs the game. It isn't a player.
2. **Players:** scan the QR code on the TV, enter a name, pick an emoji, and tap **Join**. The first person to join gets host controls on their phone.
3. When at least 3 people are in, tap **Start game**, either on the laptop or on the phone of the first person who joined (they get host controls).
4. **Keep the laptop's game screen open.** That screen runs the game, and if it goes to sleep the game pauses until it's back.

Latecomers can join any time with the same link or the QR code in the ☰ menu. They're dealt 10 cards and join the Judge rotation.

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

**One answer at a time:** once everyone has played, the Judge taps **Reveal** on their phone. Each answer flips over on the TV and is shown inside the black card, so the Judge can read it out. After the last one, the Judge picks a winner. The host can turn this off in the lobby settings.

**Already playing on phones?** Open the ☰ menu, copy the **Put it on a TV** link, and open it on the laptop or TV. It joins as a viewer and isn't counted as a player.

## Settings (host, in the lobby)

The host can change only two things:

- **How bad?**
  - 👶 Family friendly
  - 😏 Cheeky
  - 🌶️ Spicy (the default)
  - 🔥 Filthy

  Each level includes all the milder cards too.
- **Points to win:** 3 to 30, default 12. Locked once the game starts.
- **Players' names on cards:** Off, A sprinkle or Lots.

Everything else is a fixed rule:

- **Late joiners:** People who join mid-game start level with whoever is in last place.
- **Reveals:** the Judge always reveals answers one at a time.
- **One answer per black card:** there are no Pick 2 / Pick 3 cards.
- **Crowd vote:** once every answer is revealed, everyone except the Judge can tap their favorite while the Judge secretly ranks 🥇🥈🥉. There's no clock until the Judge locks in; then everyone gets 20 more seconds (phones buzz). Nobody sees a running tally or the Judge's picks, so nobody is swayed. Everyone picks a unique emoji when they join. The crowd favorite earns a ⭐ (ties all earn one) but no points. **Spend a ⭐ any round to swap your whole hand for 10 brand-new cards.** Tap "Use a star for a brand-new hand".
- **Sit out for a new hand:** no ⭐? While cards are being played (and before you've played one), tap "Sit out this round for a new hand" to swap your whole hand for 10 brand-new cards. You sit out the whole round: no answer for the Judge and no crowd vote. You're back in next round.
- **The results show:** when the Judge has locked in and the vote is over, the results come out one at a time on the TV and every phone: 🥉 3rd place, 🥈 2nd, then 🥇 1st front and center, then the ⭐ crowd favorite with the emojis of everyone who voted for it. Each shows the medal, the player's name and their card, and scores tick up as each place is revealed. The results stay up until **the next Judge** taps "Start the next round" on their phone, so everyone can laugh and look them over. (The host has a backup button on the TV.)


**Language:** the picker in the top-right corner of the TV screen, next to Menu, sets the language for the screen and the cards. If you switch during a game, the cards change when the next game starts. Players pick their own language on the join page. To add another language, translate the list in `js/i18n.js` and add a deck file like `js/cards_es.js`.

## Personalized cards

Players' names get mixed into the deck. Some white cards will mention someone else at the table ("Sean's browser history."), and some black cards will too ("What is Sean hiding in the basement? _"). You never get a white card with your own name on it. People who join mid-game are added to the mix.

The host sets this in the lobby under **Players' names on cards**:
- **Off**
- **A sprinkle** (the default): about 1 in 10 white cards and 1 in 5 black cards
- **Lots**

To write your own, add them to the `personalWhite` / `personalBlack` lists in `js/cards.js`. Use `{name}` for a player's name, or `{name2}` for a second, different player.

## Rules (standard)

- Everyone holds 10 white cards.
- Each round, one player is the **Judge**. The Judge reads the black card out loud and doesn't play.
- Everyone else plays one white card.
- Once everyone has played, the Judge reveals the answers one at a time (no names) and reads each one out.
- The Judge ranks the answers, and each place earns points:
  - 🥇 1st place: 3 points
  - 🥈 2nd place: 2 points
  - 🥉 3rd place: 1 point

  Same points whatever the group size. With only two answers (like a 3-player game), it's 🥇 3 and 🥈 2.
- Hands refill to 10 and the Judge role passes to the next player.
- The first player to reach the points to win (a lobby setting, 12 by default) wins.


**Host controls:**
- **Stop waiting — judge now** if someone has wandered off.
- **Skip round** if the Judge is asleep. Played cards go back to their owners.
- **Remove a player** with the × next to their name.
- **End game** to finish early. The leader wins.
- If the Judge goes offline during judging, the host can pick for them.
- Before anyone plays, the Judge can swap a black card they don't like.

## Adding cards

- Edit `js/cards.js` (English) or `js/cards_es.js` (Spanish). Cards are grouped by level (1 Family, 2 Cheeky, 3 Spicy, 4 Filthy). White cards are plain strings. Black cards use a single `_` for the blank. Every card takes exactly one answer.

The official Cards Against Humanity card text is released under a Creative Commons BY-NC-SA 2.0 license (non-commercial, with attribution). If you paste it in, keep the repo non-commercial and credit them.

## Renaming the game

Change `GAME_NAME` at the top of `js/app.js` and the `<title>` in `index.html`.

## Developer tools

While you're testing, the screen that starts the game (the TV/laptop) shows a 🛠 **Dev** button in the bottom-left corner. Players' phones never see it. To remove the dev tools when you're done, open `js/app.js`, find `const DEV = true;` and change it to `const DEV = false;`.

- **Bot players:** add 1, 3 or 8 bots (🤖 Karen, Chad, Gary…) or remove them all. Bots play cards, judge as Judge, rank answers and vote by themselves.
- **Speed:** slow, normal, fast or instant. You can also turn auto-play off and press **Bots act now** to step through a round.
- **End vote timer:** skip the crowd-vote countdown.
- **Give points:** pick any player and give them −1, +1 or +3 points, or make them win. Use it to test the end screen.

Bots live in the host's browser and count as real players, so name cards, scoring and stars all react to them.

## Good to know

- **Connectivity:** people on the same Wi-Fi almost always connect fine. Players on cellular data usually work too. On some very strict networks (some corporate Wi-Fi, a few mobile carriers) a direct connection can't be made, and that player will see "Reconnecting…". Moving to the shared Wi-Fi fixes it.
- Matchmaking uses PeerJS's free public server. To use your own, run [peerjs-server](https://github.com/peers/peerjs-server) and add `?peerserver=yourhost:port` to the link.
- **Testing on one computer:** run `python3 -m http.server 8080` in this folder, then open `http://localhost:8080/?transport=local` in several tabs. That mode connects tabs inside one browser without any network, and each tab is its own player.
- Game rules are tested in `tests/engine.test.js`. Run it with `node tests/engine.test.js`.

## Credits

Inspired by Cards Against Humanity, which isn't affiliated with this project. Uses [PeerJS](https://github.com/peers/peerjs) (MIT) and [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) (MIT).
