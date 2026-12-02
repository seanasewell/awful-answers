/*
 * Interface translations. The English text itself is the key.
 * To add a language: copy the `es` block, translate the right-hand side, and add it to LANGS.
 * Anything missing falls back to English.
 */
(function () {
  'use strict';

  const LANGS = [
    { id: 'en', name: 'English' },
    { id: 'es', name: 'Español' },
  ];

  const DICT = {
    es: {
      'Game restored — players will reconnect automatically.': 'Juego restaurado: los jugadores se reconectarán solos.',
      'The host removed you from the game.': 'El anfitrión te sacó del juego.',
      'The host closed the game.': 'El anfitrión cerró el juego.',
      'Added {w} white and {b} black cards': 'Se agregaron {w} cartas blancas y {b} negras',
      'Not connected — reconnecting…': 'Sin conexión: reconectando…',
      'DRAW {n}': 'TOMA {n}',
      'PICK {n}': 'ELIGE {n}',
      'A party game for horrible people': 'Un juego de fiesta para gente horrible',
      'Your name': 'Tu nombre',
      'e.g. Sam': 'ej. Sam',
      'Start a new game': 'Empezar un juego nuevo',
      'Start a game on this screen as the TV': 'Empezar un juego en esta pantalla como la TV',
      "or join a friend's game": 'o únete al juego de un amigo',
      CODE: 'CÓDIGO',
      Join: 'Unirme',
      'Everyone plays on their own phone. The person who starts the game is the host — keep that screen open. Got a TV? Start the game from a laptop with “on this screen as the TV”, then cast or plug that laptop into the TV.':
        'Cada quien juega en su celular. Quien empieza el juego es el anfitrión: deja esa pantalla abierta. ¿Tienes TV? Empieza el juego desde una laptop con “en esta pantalla como la TV” y luego transmite o conecta la laptop a la TV.',
      'Joining game {code}': 'Uniéndote al juego {code}',
      'Join game': 'Unirme al juego',
      'Show this game on this screen as the TV': 'Mostrar este juego en esta pantalla como la TV',
      'Start my own game instead': 'Mejor empezar mi propio juego',
      Cancel: 'Cancelar',
      "Can't find game {code} yet.": 'Todavía no encuentro el juego {code}.',
      'Check the code, and make sure the host still has the game open. Retrying…':
        'Revisa el código y asegúrate de que el anfitrión tenga el juego abierto. Reintentando…',
      'Connecting to game {code}…': 'Conectando al juego {code}…',
      Room: 'Sala',
      '{n} pts': '{n} pts',
      Scores: 'Puntos',
      Menu: 'Menú',
      'Tap to turn on sound effects': 'Toca para activar los efectos de sonido',
      'Opening the room so players can connect…': 'Abriendo la sala para que se conecten los jugadores…',
      'Lost connection to the internet matchmaker — retrying. Players already connected can keep playing.':
        'Se perdió la conexión con el servidor: reintentando. Los jugadores ya conectados pueden seguir jugando.',
      "Can't reach the host. Make sure the host's game screen is still open. Retrying…":
        'No se puede conectar con el anfitrión. Asegúrate de que su pantalla siga abierta. Reintentando…',
      'Reconnecting…': 'Reconectando…',
      '{name} wins!': '¡{name} gana!',
      'Game over': 'Fin del juego',
      'First to {n} points.': 'El primero en llegar a {n} puntos.',
      '{name} wins the round!': '¡{name} gana la ronda!',
      "You're the Card Czar. Read the card out loud. Waiting for answers ({prog}).":
        'Eres el Zar de las Cartas. Lee la carta en voz alta. Esperando respuestas ({prog}).',
      "You're sitting out this round with a fresh hand. Waiting for others ({prog}).":
        'Descansas esta ronda con una mano nueva. Esperando a los demás ({prog}).',
      'Your answer is in. Waiting for others ({prog}).': 'Tu respuesta ya está. Esperando a los demás ({prog}).',
      '{czar} is the Card Czar. Pick {n} cards in order.': '{czar} es el Zar de las Cartas. Elige {n} cartas en orden.',
      '{czar} is the Card Czar. Pick 1 card.': '{czar} es el Zar de las Cartas. Elige 1 carta.',
      'Tap your favorite answer to pick the winner.': 'Toca tu respuesta favorita para elegir al ganador.',
      'Tap Reveal to show each answer, then read it out loud. ({r}/{n})':
        'Toca Revelar para mostrar cada respuesta y léela en voz alta. ({r}/{n})',
      '{czar} is choosing the winner…': '{czar} está eligiendo al ganador…',
      '{czar} is revealing the answers… ({r}/{n})': '{czar} está revelando las respuestas… ({r}/{n})',
      'Auto ({n})': 'Automático ({n})',
      'Family friendly': 'Familiar',
      Cheeky: 'Pícaro',
      Spicy: 'Picante',
      Filthy: 'Sin filtro',
      'Game settings': 'Configuración del juego',
      'How dirty?': '¿Qué tan subido de tono?',
      'Card language': 'Idioma de las cartas',
      'Points to win': 'Puntos para ganar',
      'Auto: 7 points for 3–4 players, 6 for 5–6, 5 for 7, 4 for 8 or more.':
        'Automático: 7 puntos para 3–4 jugadores, 6 para 5–6, 5 para 7, 4 para 8 o más.',
      'Crowd vote after each round': 'Votación del público después de cada ronda',
      Off: 'Apagado',
      '{n} seconds': '{n} segundos',
      '<b>Crowd favorite gets a point too</b> — otherwise they just get a ⭐.':
        '<b>El favorito del público también gana un punto</b>; si no, solo gana una ⭐.',
      "Players' names on cards": 'Nombres de los jugadores en las cartas',
      'A sprinkle': 'Un poquito',
      Lots: 'Muchos',
      'Sound effects': 'Efectos de sonido',
      'On the TV (or the Czar’s phone)': 'En la TV (o el celular del Zar)',
      'Every phone': 'En todos los celulares',
      '<b>Pick 2 / Pick 3 cards</b> — black cards that need more than one answer.':
        '<b>Cartas de Elige 2 / Elige 3</b>: cartas negras que necesitan más de una respuesta.',
      '<b>Reveal answers one at a time</b> — the Card Czar taps to flip each answer so it can be read out.':
        '<b>Revelar respuestas una por una</b>: el Zar toca para voltear cada respuesta y leerla.',
      '<b>Rebooting the Universe</b> — players may trade in 1 point to swap their whole hand.':
        '<b>Reiniciar el Universo</b>: los jugadores pueden cambiar 1 punto por una mano nueva.',
      'Add your own cards ({w} white · {b} black in the deck)': 'Agrega tus propias cartas ({w} blancas · {b} negras en el mazo)',
      "One card per line. For black cards, use _ for each blank. Write {name} to drop in a random player's name.":
        'Una carta por línea. En las cartas negras usa _ para cada espacio. Escribe {name} para poner el nombre de un jugador al azar.',
      'White cards, one per line': 'Cartas blancas, una por línea',
      'Black cards, one per line (use _ for blanks)': 'Cartas negras, una por línea (usa _ para los espacios)',
      'Add cards': 'Agregar cartas',
      'Scan the code or send this link. People can join any time — even mid-game.':
        'Escanea el código o manda este enlace. Se puede entrar en cualquier momento, incluso a mitad del juego.',
      Copy: 'Copiar',
      Share: 'Compartir',
      '{n} vote(s)': '{n} voto(s)',
      'your vote': 'tu voto',
      'Crowd vote! Tap the answer you think was funniest.': '¡Votación del público! Toca la respuesta que te pareció más chistosa.',
      '{s}s left · {a}/{b} voted': 'quedan {s} s · votaron {a}/{b}',
      'Crowd favorite: {names}': 'Favorito del público: {names}',
      'Nobody voted this time': 'Nadie votó esta vez',
      'Next round in {s}s': 'Siguiente ronda en {s} s',
      "You're not in this game.": 'No estás en este juego.',
      host: 'anfitrión',
      you: 'tú',
      Remove: 'Quitar',
      'Start game ({n} players)': 'Empezar ({n} jugadores)',
      'You need at least 3 players.': 'Se necesitan al menos 3 jugadores.',
      'Waiting for {name} to start the game…': 'Esperando a que {name} empiece el juego…',
      'the host': 'el anfitrión',
      'Players ({n})': 'Jugadores ({n})',
      'Stop waiting — judge now': 'Ya no esperar: juzgar ahora',
      'Skip round': 'Saltar ronda',
      'Your hand': 'Tu mano',
      "You don't play this round. When everyone's in, you'll pick the funniest answer.":
        'No juegas esta ronda. Cuando todos respondan, elegirás la respuesta más chistosa.',
      'Draw a different black card': 'Sacar otra carta negra',
      "You're sitting out this round. Here's your brand new hand for next round.":
        'Descansas esta ronda. Aquí está tu mano nueva para la siguiente.',
      'You played': 'Jugaste',
      'Take it back': 'Retirarla',
      'Play these {n} cards': 'Jugar estas {n} cartas',
      'Play this card': 'Jugar esta carta',
      'Select {n} more': 'Elige {n} más',
      'Hate your hand? Sit out this round and get 10 new cards.': '¿Odias tu mano? Descansa esta ronda y recibe 10 cartas nuevas.',
      'Or trade 1 point for a new hand and keep playing.': 'O cambia 1 punto por una mano nueva y sigue jugando.',
      'The Card Czar is offline — as host, you can judge for them.': 'El Zar está desconectado: como anfitrión, puedes juzgar por él.',
      'Tap your favorite answer': 'Toca tu respuesta favorita',
      'Pick this as the winner': 'Elegir esta como ganadora',
      'Reveal answer {a} of {b}': 'Revelar respuesta {a} de {b}',
      'Vote for your favorite': 'Vota por tu favorita',
      "Everyone's answers": 'Las respuestas de todos',
      'Skip voting — next round': 'Saltar votación: siguiente ronda',
      'Next round': 'Siguiente ronda',
      'Waiting for {name} to start the next round…': 'Esperando a que {name} empiece la siguiente ronda…',
      'the Card Czar': 'el Zar',
      'Final scores': 'Puntuación final',
      'Play again': 'Jugar otra vez',
      'Same players, scores reset. New people can still join with the link.':
        'Mismos jugadores, puntos en cero. Todavía pueden entrar más personas con el enlace.',
      'Waiting for the host to start a new game…': 'Esperando a que el anfitrión empiece un juego nuevo…',
      'Crowd favorite of the game: {names} ({n} stars)': 'Favorito del público del juego: {names} ({n} estrellas)',
      offline: 'desconectado',
      'sitting out': 'descansando',
      played: 'jugó',
      'thinking…': 'pensando…',
      czar: 'zar',
      Scoreboard: 'Marcador',
      'First to {n} wins': 'Gana el primero en llegar a {n}',
      'Round {n}': 'Ronda {n}',
      'Invite more players': 'Invitar a más jugadores',
      'Put it on a TV': 'Ponerlo en la TV',
      'Open this link on a laptop or smart TV (then cast or plug it into the TV). It shows the black card, answers and scores — no hand.':
        'Abre este enlace en una laptop o smart TV (y transmítelo o conéctalo a la TV). Muestra la carta negra, las respuestas y los puntos, sin la mano de nadie.',
      Language: 'Idioma',
      Game: 'Juego',
      'Reboot the Universe (trade 1 point for a new hand)': 'Reiniciar el Universo (cambiar 1 punto por una mano nueva)',
      'Skip this round': 'Saltar esta ronda',
      'End game now': 'Terminar el juego ahora',
      'Close the room for everyone': 'Cerrar la sala para todos',
      'Stop showing this game': 'Dejar de mostrar este juego',
      'Leave game': 'Salir del juego',
      Close: 'Cerrar',
      'Scan to join on your phone': 'Escanea para jugar desde tu celular',
      'or open {url}': 'o abre {url}',
      'Room code': 'Código de sala',
      'Nobody here yet…': 'Todavía no hay nadie…',
      'Waiting for the host to start the game…': 'Esperando a que el anfitrión empiece el juego…',
      '{czar} is the Card Czar': '{czar} es el Zar de las Cartas',
      'Answers in:': 'Respuestas:',
      '{czar} is picking the winner…': '{czar} está eligiendo al ganador…',
      '{czar}, tap Reveal on your phone to show the first answer': '{czar}, toca Revelar en tu celular para mostrar la primera respuesta',
      'Answer {a} of {b}': 'Respuesta {a} de {b}',
      'Join any time': 'Únete cuando quieras',
      'Enter your name first': 'Primero escribe tu nombre',
      'Enter the 4-letter room code': 'Escribe el código de 4 letras',
      "You've already picked {n}. Tap one to unselect it.": 'Ya elegiste {n}. Toca una para quitarla.',
      "Sit out this round? You won't play a card this round, and your whole hand gets swapped for 10 new cards.":
        '¿Descansar esta ronda? No jugarás carta esta ronda y toda tu mano se cambiará por 10 cartas nuevas.',
      'Trade in 1 point to throw away your whole hand and draw a fresh one?': '¿Cambiar 1 punto para tirar toda tu mano y sacar una nueva?',
      'Skip this round? Played cards go back to their owners and the next person becomes Card Czar.':
        '¿Saltar esta ronda? Las cartas jugadas regresan a sus dueños y el siguiente jugador será el Zar.',
      'End the game now? The current leader wins.': '¿Terminar el juego ahora? Gana quien va adelante.',
      'Remove {name} from the game?': '¿Sacar a {name} del juego?',
      'Leave the game? Your points will be lost.': '¿Salir del juego? Perderás tus puntos.',
      'You left the game.': 'Saliste del juego.',
      'Close the room? Everyone will be disconnected and the game will be deleted.':
        '¿Cerrar la sala? Todos se desconectarán y el juego se borrará.',
      'Link copied!': '¡Enlace copiado!',
      'Join my {game} game!': '¡Únete a mi juego de {game}!',
      'Please enter a name.': 'Escribe un nombre.',
      '{name} reconnected': '{name} se reconectó',
      'That name is already taken in this game.': 'Ese nombre ya está en uso en este juego.',
      '{name} joined the game': '{name} se unió al juego',
      'Only the host can remove players.': 'Solo el anfitrión puede sacar jugadores.',
      "The host can't be removed.": 'No se puede sacar al anfitrión.',
      'No such player.': 'Ese jugador no existe.',
      '{name} left the game': '{name} salió del juego',
      '{name} (the Card Czar) left — new round': '{name} (el Zar) se fue: nueva ronda',
      'No answers left — new round': 'No quedan respuestas: nueva ronda',
      'Only the host can change settings.': 'Solo el anfitrión puede cambiar la configuración.',
      'Only the host can add cards.': 'Solo el anfitrión puede agregar cartas.',
      'Host added {w} white and {b} black custom cards': 'El anfitrión agregó {w} cartas blancas y {b} negras',
      'Only the host can start the game.': 'Solo el anfitrión puede empezar el juego.',
      'Game already running.': 'El juego ya empezó.',
      'Game on!': '¡A jugar!',
      'Round {n} — {name} is the Card Czar': 'Ronda {n}: {name} es el Zar',
      "It's not time to play cards.": 'Todavía no es momento de jugar cartas.',
      "The Card Czar doesn't play this round.": 'El Zar no juega esta ronda.',
      'Unknown player.': 'Jugador desconocido.',
      "You're sitting out this round.": 'Estás descansando esta ronda.',
      'You already played this round.': 'Ya jugaste esta ronda.',
      'Pick exactly {n} card(s).': 'Elige exactamente {n} carta(s).',
      'Duplicate card.': 'Carta repetida.',
      "That card isn't in your hand.": 'Esa carta no está en tu mano.',
      'Too late to change your answer.': 'Ya es tarde para cambiar tu respuesta.',
      'Nothing to take back.': 'No hay nada que retirar.',
      'You can only do that while cards are being played.': 'Solo puedes hacer eso mientras se juegan las cartas.',
      '{name} is sitting out this round for a new hand': '{name} descansa esta ronda para tener una mano nueva',
      'All answers are in — the Card Czar is choosing': 'Ya están todas las respuestas: el Zar está eligiendo',
      'All answers are in — time to reveal them': 'Ya están todas las respuestas: hora de revelarlas',
      'Only the host can do that.': 'Solo el anfitrión puede hacer eso.',
      'Not in the playing phase.': 'No es la fase de juego.',
      'Nobody has played a card yet.': 'Nadie ha jugado una carta todavía.',
      'Not judging right now.': 'No se está juzgando ahora.',
      'Only the Card Czar reveals answers.': 'Solo el Zar revela las respuestas.',
      'All answers are already showing.': 'Ya se ven todas las respuestas.',
      'Only the Card Czar picks the winner.': 'Solo el Zar elige al ganador.',
      'Reveal every answer before picking.': 'Revela todas las respuestas antes de elegir.',
      'Invalid pick.': 'Elección no válida.',
      '{name} wins the game!': '¡{name} gana el juego!',
      '{name} wins the round — now vote for the crowd favorite!': '{name} gana la ronda: ¡ahora voten por el favorito del público!',
      '{name} wins the round': '{name} gana la ronda',
      'Voting is closed.': 'La votación ya cerró.',
      "You can't vote for yourself.": 'No puedes votar por ti.',
      'Invalid vote.': 'Voto no válido.',
      'Not between rounds.': 'No estamos entre rondas.',
      'The Card Czar or host starts the next round.': 'El Zar o el anfitrión empiezan la siguiente ronda.',
      'Only the host can skip.': 'Solo el anfitrión puede saltar.',
      'Nothing to skip.': 'No hay nada que saltar.',
      'Round skipped — next Card Czar': 'Ronda saltada: siguiente Zar',
      'Too late.': 'Demasiado tarde.',
      'Only the Card Czar can do that.': 'Solo el Zar puede hacer eso.',
      'Someone already played a card.': 'Alguien ya jugó una carta.',
      'New black card drawn': 'Nueva carta negra',
      'Rebooting is turned off.': 'Reiniciar está desactivado.',
      'You need at least 1 point to reboot.': 'Necesitas al menos 1 punto para reiniciar.',
      'Wait until the czar has picked.': 'Espera a que el Zar elija.',
      'Game not running.': 'El juego no está en marcha.',
      '{name} traded a point to reboot the universe': '{name} cambió un punto para reiniciar el universo',
      'Only the host can end the game.': 'Solo el anfitrión puede terminar el juego.',
      'Unknown action.': 'Acción desconocida.',
    },
  };

  function detect() {
    try {
      const saved = localStorage.getItem('aa-lang');
      if (saved && (saved === 'en' || DICT[saved])) return saved;
    } catch (e) {}
    const nav = (navigator.language || 'en').slice(0, 2).toLowerCase();
    return DICT[nav] ? nav : 'en';
  }

  const I18N = {
    langs: LANGS,
    lang: detect(),
    set(id) {
      if (id !== 'en' && !DICT[id]) return;
      this.lang = id;
      try {
        localStorage.setItem('aa-lang', id);
      } catch (e) {}
    },
    t(key, params) {
      const d = DICT[this.lang];
      let s = (d && d[key]) || key;
      if (params)
        s = s.replace(/\{(\w+)\}/g, (m, k) => (params[k] != null ? params[k] : m));
      return s;
    },
    missing(lang) {
      return Object.keys(DICT.es).filter((k) => !(DICT[lang] || {})[k]);
    },
  };
  window.I18N = I18N;
})();
