// Tiny localisation layer (Russian / English). Yandex Games requires localisation by player language.

const D = {
  ru: {
    loading: 'Загрузка…',
    botAdd: '🤖 + Бот',
    botDel: '🤖 − Бот',
    quickPlay: '⚡ Быстрая игра',
    quickHint: 'Сразу в открытую комнату к другим игрокам',
    waitQuick: 'Ищем соперников… Если никого нет, добавим ботов.',
    autoStart: 'Матч начнётся через {n} с',
    help: 'Как играть',
    howToPlay: 'Как играть',
    close: 'Закрыть',
    helpHtml: `
      <h3>Цель</h3><p>Сбрасывай соперников с арены. Очко — за каждого сброшенного. Раунд 2:30, побеждает тот, у кого больше очков.</p>
      <h3>Управление</h3>
      <ul><li><b>WASD / стрелки</b> — бег</li><li><b>Пробел</b> — прыжок</li><li><b>Shift</b> — рывок (сбивает того, в кого врезался)</li><li><b>E или клик</b> — толчок (бьёт конусом перед тобой, вплотную)</li><li><b>Телефон:</b> джойстик слева, кнопки ✋ толчок, ⚡ рывок, ⤒ прыжок</li></ul>
      <h3>Очки</h3><ul><li>+1 — ты сбросил соперника (в течение 4 с после твоего удара)</li><li>−1 — ты упал сам (ниже 0 не уходит)</li><li>Чем чаще игрока бьют, тем дальше его отбрасывает</li><li>После падения — респавн через 2 с и 2 с неуязвимости</li></ul>
      <h3>Карты</h3><ul><li><b>Классическая</b> — платформы, колонны, ящики</li><li><b>Лавовая</b> — вокруг лава</li><li><b>Ледяная</b> — скользко, тормозишь не сразу</li></ul>
      <h3>Комнаты</h3><ul><li><b>Быстрая игра</b> — открытая комната, матч стартует сам, когда набралось 2+ игроков. Если никого нет, через несколько секунд придут боты</li><li><b>Создать комнату</b> — приватная, зови друзей по коду, хозяин сам выбирает карту, может добавить ботов и жмёт СТАРТ</li></ul>
      <h3>Голос</h3><p>Кнопка 🎤 включает микрофон (браузер спросит разрешение). Слышат только игроки комнаты. Рядом с игроком 🔊 — выключить его звук. Подсказка: клавиша H или F1 открывает эту справку.</p>`,
    nickname: 'Ваше имя',
    createRoom: 'Создать комнату',
    or: 'или',
    codePh: 'КОД',
    join: 'Войти',
    stats: 'Матчей: {games} · Побед: {wins} · Рекорд очков: {best}',
    roomCode: 'Код комнаты',
    copy: 'Копировать',
    copied: 'Скопировано!',
    players: 'Игроки',
    waiting: 'Ждём игрока…',
    host: 'Хозяин комнаты',
    map: 'Карта',
    map_classic: 'Классическая арена',
    map_lava: 'Лавовая арена',
    map_ice: 'Ледяная арена',
    mapd_classic: 'Платформы, колонны и ящики',
    mapd_lava: 'Лава вокруг — не упади!',
    mapd_ice: 'Скользко! Держись крепче',
    start: 'СТАРТ',
    startWait: 'Ждём, пока хозяин начнёт игру…',
    needPlayers: 'Для старта нужно минимум 2 игрока',
    leave: 'Выйти',
    mic: 'Микрофон',
    micOn: 'Микрофон включён',
    micOff: 'Микрофон выключен',
    muteTip: 'Выключить звук этого игрока',
    micAskTitle: 'Голосовой чат',
    micAskText: 'Чтобы говорить с игроками комнаты, игре нужен доступ к микрофону. Браузер спросит разрешение. Звук получают только игроки вашей комнаты.',
    allow: 'Разрешить',
    cancel: 'Отмена',
    micDenied: 'Нет доступа к микрофону. Проверьте разрешения браузера.',
    micUnsupported: 'Голосовой чат не поддерживается в этом браузере.',
    go: 'ПОЕХАЛИ!',
    time: 'Время',
    results: 'Итоги',
    winner: 'Победитель: {name}!',
    winners: 'Победители: {name}!',
    draw: 'Ничья!',
    wonByLeave: 'Остальные игроки вышли',
    youWin: 'Ты победил!',
    playAgain: 'Играть ещё',
    toLobby: 'В лобби',
    waitHost: 'Ждём решения хозяина комнаты…',
    knocked: '{a} сбросил {v}',
    fellLava: '{v} сгорел в лаве',
    fellVoid: '{v} упал с арены',
    menu: 'Меню',
    resume: 'Продолжить',
    sound: 'Звук',
    fullscreen: 'Полный экран',
    ping: 'пинг',
    errRoom: 'Комната не найдена. Проверьте код.',
    errFull: 'В комнате уже 4 игрока.',
    errStarted: 'Игра в этой комнате уже идёт.',
    errConn: 'Не удалось подключиться к серверу. Попробуйте позже.',
    errLost: 'Соединение потеряно.',
    errNoServer: 'Адрес сервера не настроен.',
    errBusy: 'Сервер занят, попробуйте ещё раз.',
    enterCode: 'Введите код комнаты из 4 букв.',
    controls: 'WASD / стрелки — бег · ПРОБЕЛ — прыжок · SHIFT — рывок · E / клик — толчок',
    controlsTouch: 'Джойстик — бег · кнопки — прыжок, рывок, толчок',
    roundInfo: 'Сбрасывай соперников с арены — очко за каждого!',
    you: 'вы',
    respawn: 'Возрождение через {n}…',
  },
  en: {
    botAdd: '🤖 + Bot',
    botDel: '🤖 − Bot',
    quickPlay: '⚡ Quick play',
    quickHint: 'Jump straight into an open room with other players',
    waitQuick: 'Looking for opponents… If nobody joins, bots will fill in.',
    autoStart: 'Match starts in {n} s',
    help: 'How to play',
    howToPlay: 'How to play',
    close: 'Close',
    helpHtml: `
      <h3>Goal</h3><p>Knock opponents off the arena. One point for each. The round lasts 2:30; most points wins.</p>
      <h3>Controls</h3>
      <ul><li><b>WASD / arrows</b> — move</li><li><b>Space</b> — jump</li><li><b>Shift</b> — dash (knocks back whoever you hit)</li><li><b>E or click</b> — push (a short cone in front of you)</li><li><b>Mobile:</b> joystick on the left, buttons ✋ push, ⚡ dash, ⤒ jump</li></ul>
      <h3>Scoring</h3><ul><li>+1 — you knocked someone off (within 4 s of your hit)</li><li>−1 — you fell on your own (never below 0)</li><li>The more a player is hit, the further they fly</li><li>After a fall: respawn in 2 s with 2 s of invulnerability</li></ul>
      <h3>Maps</h3><ul><li><b>Classic</b> — platforms, pillars, crates</li><li><b>Lava</b> — lava all around</li><li><b>Ice</b> — slippery, you slide</li></ul>
      <h3>Rooms</h3><ul><li><b>Quick play</b> — open room, the match starts automatically once 2+ players are in. If nobody joins, bots fill in after a few seconds</li><li><b>Create room</b> — private, invite friends by code, the host picks the map, can add bots and presses START</li></ul>
      <h3>Voice</h3><p>The 🎤 button turns your mic on (the browser will ask). Only players in your room hear you. Use 🔊 next to a player to mute them. Tip: press H or F1 to open this help.</p>`,
    loading: 'Loading…',
    nickname: 'Your name',
    createRoom: 'Create room',
    or: 'or',
    codePh: 'CODE',
    join: 'Join',
    stats: 'Matches: {games} · Wins: {wins} · Best score: {best}',
    roomCode: 'Room code',
    copy: 'Copy',
    copied: 'Copied!',
    players: 'Players',
    waiting: 'Waiting for player…',
    host: 'Room host',
    map: 'Map',
    map_classic: 'Classic Arena',
    map_lava: 'Lava Arena',
    map_ice: 'Ice Arena',
    mapd_classic: 'Platforms, pillars and crates',
    mapd_lava: 'Lava all around, do not fall!',
    mapd_ice: 'Slippery! Hold on tight',
    start: 'START',
    startWait: 'Waiting for the host to start…',
    needPlayers: 'At least 2 players are needed to start',
    leave: 'Leave',
    mic: 'Microphone',
    micOn: 'Microphone on',
    micOff: 'Microphone off',
    muteTip: 'Mute this player',
    micAskTitle: 'Voice chat',
    micAskText: 'To talk to the players in your room the game needs microphone access. Your browser will ask for permission. Only players in your room can hear you.',
    allow: 'Allow',
    cancel: 'Cancel',
    micDenied: 'No microphone access. Check your browser permissions.',
    micUnsupported: 'Voice chat is not supported in this browser.',
    go: 'GO!',
    time: 'Time',
    results: 'Results',
    winner: 'Winner: {name}!',
    winners: 'Winners: {name}!',
    draw: 'Draw!',
    wonByLeave: 'All other players left',
    youWin: 'You win!',
    playAgain: 'Play again',
    toLobby: 'Back to lobby',
    waitHost: 'Waiting for the room host…',
    knocked: '{a} knocked off {v}',
    fellLava: '{v} burned in lava',
    fellVoid: '{v} fell off the arena',
    menu: 'Menu',
    resume: 'Resume',
    sound: 'Sound',
    fullscreen: 'Fullscreen',
    ping: 'ping',
    errRoom: 'Room not found. Check the code.',
    errFull: 'The room already has 4 players.',
    errStarted: 'A match is already running in this room.',
    errConn: 'Could not connect to the server. Try again later.',
    errLost: 'Connection lost.',
    errNoServer: 'Server address is not configured.',
    errBusy: 'Server is busy, please try again.',
    enterCode: 'Enter the 4-letter room code.',
    controls: 'WASD / arrows — move · SPACE — jump · SHIFT — dash · E / click — push',
    controlsTouch: 'Joystick — move · buttons — jump, dash, push',
    roundInfo: 'Knock opponents off the arena: one point for each!',
    you: 'you',
    respawn: 'Respawning in {n}…',
  },
};

const RU_LIKE = ['ru', 'be', 'kk', 'uk', 'uz', 'ky', 'tg', 'tk', 'hy', 'az', 'ka', 'mo', 'tt', 'ba', 'os'];
let lang = 'en';

export function pickLang(code) {
  const c = String(code || '').toLowerCase().slice(0, 2);
  return RU_LIKE.includes(c) ? 'ru' : 'en';
}
export function setLang(code) { lang = pickLang(code); document.documentElement.lang = lang; return lang; }
export function getLang() { return lang; }

export function t(key, vars) {
  let s = D[lang][key] ?? D.en[key] ?? key;
  if (vars) for (const k in vars) s = s.replace(`{${k}}`, vars[k]);
  return s;
}

export function applyI18n(root = document) {
  root.querySelectorAll('[data-i18n]').forEach((el) => { el.textContent = t(el.dataset.i18n); });
  root.querySelectorAll('[data-i18n-ph]').forEach((el) => { el.placeholder = t(el.dataset.i18nPh); });
  root.querySelectorAll('[data-i18n-title]').forEach((el) => { el.title = t(el.dataset.i18nTitle); });
}
