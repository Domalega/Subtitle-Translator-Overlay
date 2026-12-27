'use strict';

// Local teaching material. Levels control the amount of support, not a
// proficiency estimate for the speaker or a score for arbitrary subtitles.
(function (root) {
  const levels = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2', 'Native'];
  // Each set applies to a whole utterance only. Keep the original in Native.
  const readings = [
    ["It's been a while since I've had a roommate.", "I had a roommate a long time ago.",
      "I haven't had a roommate for a long time.", "It's been a long time since I last had a roommate.",
      "It's been quite a while since I had a roommate.",
      "Quite some time has passed since I last had a roommate.",
      "I haven't had a roommate in a good long while."],
    ["I can't figure out what's going on.", "I don't understand.", "I don't understand what is happening.",
      "I can't understand what's happening.", "I can't work out what's going on.",
      "I can't make sense of what's happening.", "I can't make head or tail of what's going on."],
    ["I have no idea what you're talking about.", "I don't understand you.", "I don't know what you mean.",
      "I have no idea what you mean.", "I don't follow what you're saying.",
      "I'm at a loss as to what you mean.", "I haven't the faintest idea what you're getting at."],
    ["We need to get out of here.", "We must go.", "We need to leave this place.",
      "We have to leave here.", "We've got to get out of here.",
      "It's time we made our exit.", "We'd better make ourselves scarce."],
    ["I'll be right back.", "I will come back soon.", "I will be back in a minute.",
      "I'll be back in a moment.", "I'll be back in no time.",
      "I'll only be gone a moment.", "I'll be back before you know it."],
    ["It's up to you.", "You choose.", "You can decide.", "It's your choice.",
      "The decision is yours.", "I'll leave that for you to decide.", "It's entirely at your discretion."],
    ["What are you doing here?", "Why are you here?", "What are you doing in this place?",
      "What brings you here?", "How come you're here?", "What brings you here of all places?",
      "To what do I owe this unexpected visit?"],
    ["Don't give up!", "Keep trying!", "Don't stop trying!", "Keep going!",
      "Hang in there!", "Don't lose heart!", "Don't throw in the towel!"]
  ];

  // Keyed by the original, so a change in the ordering of readings cannot
  // attach someone else's answer. Both register choices have the same intent.
  const contrasts = new Map([
    ["It's been a while since I've had a roommate.", [
      'Я уже давно живу без соседа по комнате.', 'Я уже давно живу с соседом по комнате.',
      "I've had the same roommate for a long time.",
      'Since указывает на прошлый момент. С тех пор говорящий живёт без соседа по комнате.',
      'It has been some time since I last had a roommate.', "I haven't had a roommate in ages.",
      'It has been some time звучит сдержанно. In ages — разговорное преувеличение, которое подчёркивает долгий перерыв.']],
    ["I can't figure out what's going on.", [
      'Я не понимаю, что происходит.', 'Я не хочу знать, что происходит.', "I don't want to know what's going on.",
      'Can’t figure out говорит о трудности понимания. Don’t want to означает отсутствие желания.',
      'I am unable to determine what is happening.', "I can't make head or tail of it.",
      'Unable to determine звучит сдержанно и подходит для отчёта. Разговорная идиома make head or tail of подчёркивает полную растерянность.']],
    ["I have no idea what you're talking about.", [
      'Я не понимаю, о чём ты.', 'Я не согласен с тобой.', 'I disagree with you.',
      'Have no idea выражает непонимание. Для несогласия есть disagree.',
      'I am unsure what you are referring to.', "I've got no clue what you're on about.",
      'Referring to нейтрально указывает на предмет разговора. No clue и on about звучат по-разговорному и могут передавать раздражение.']],
    ['We need to get out of here.', [
      'Нам нужно уйти отсюда.', 'Нам нужно вернуться сюда.', 'We need to come back here.',
      'Get out of here указывает на уход из этого места. Come back означает вернуться.',
      'We need to leave the premises.', "We've got to get out of here.",
      'The premises обозначает территорию или помещение в официальной речи. We’ve got to и get out of here передают разговорную срочность.']],
    ["I'll be right back.", [
      'Я скоро вернусь.', 'Я уже вернулся.', 'I am already back.',
      'I’ll означает I will. Возвращение ещё впереди, а right подчёркивает, что ждать недолго.',
      'I will return shortly.', "I'll be back in a sec.",
      'Return shortly подходит для объявления. In a sec — дружеское сокращение от in a second.']],
    ["It's up to you.", [
      'Решать тебе.', 'Решать мне.', "It's my decision.",
      'После up to называют того, кто принимает решение. Здесь это you.',
      'The decision is entirely at your discretion.', "It's your call.",
      'At your discretion — официальная формулировка о праве выбора. Your call передаёт тот же смысл в разговоре.']],
    ['What are you doing here?', [
      'Что ты здесь делаешь?', 'Куда ты идёшь?', 'Where are you going?',
      'What спрашивает о действии, here указывает на это место. Where спрашивает о месте или направлении.',
      'May I ask the purpose of your visit?', 'How come you’re here?',
      'May I ask смягчает вопрос, а purpose of your visit звучит официально. How come выражает разговорное удивление.']],
    ["Don't give up!", [
      'Не сдавайся!', 'Прекрати попытки!', 'Stop trying!',
      'Give up значит сдаться. Слово don’t превращает фразу в призыв продолжать.',
      'I encourage you to persevere.', 'Hang in there!',
      'Persevere означает настойчиво продолжать усилия. Hang in there — короткая дружеская поддержка.']]
  ]);

  // Practice register on phrases from arbitrary captions as well as examples.
  const registers = [
    ['lend me a hand', 'provide assistance', 'lend me a hand', 'Lend me a hand — дружеская просьба помочь. Provide assistance встречается в официальной речи.'],
    ['keep an eye on', 'monitor', 'keep an eye on', 'Monitor звучит профессионально. Keep an eye on — разговорная просьба присмотреть.'],
    ['running out of', 'nearly exhausted', 'running out of', 'Nearly exhausted подходит для отчёта. Running out of подчёркивает, что ещё немного осталось.'],
    ['a shortage of', 'a shortage of', 'not enough', 'A shortage of чаще встречается в отчётах. Not enough естественно в разговоре.'],
    ['gonna', 'going to', 'gonna', 'Gonna передаёт разговорное произношение. В деловом письме обычно пишут going to.'],
    ['wanna', 'want to', 'wanna', 'Wanna передаёт слитное произношение want to в непринуждённой речи.'],
    ['kids', 'children', 'kids', 'Children нейтрально и подходит для официального текста. Kids звучит непринуждённо.'],
    ['assist', 'assist', 'help out', 'Assist чаще встречается в официальной речи, help out — в дружеской просьбе.'],
    ['prior to', 'prior to', 'before', 'Prior to характерно для документов. Before проще и естественнее в разговоре.'],
    ['approximately', 'approximately', 'about', 'Для примерного количества в отчёте часто пишут approximately. В разговоре короче сказать about.'],
    ['obtain', 'obtain', 'get', 'В значении «получить» obtain характерно для официальных документов, get — для повседневной речи.'],
    ['figure out', 'determine', 'figure out', 'Determine в значении «выяснить» характерно для отчётов. Figure out звучит разговорнее.'],
    ['put up with', 'tolerate', 'put up with', 'Tolerate — более формальный вариант. Put up with звучит разговорно и часто передаёт раздражение.'],
    ['right now', 'immediately', 'right now', 'В требовании immediately звучит более официально, а right now — более разговорно.'],
    ['in the vicinity of', 'in the vicinity of', 'near', 'In the vicinity of характерно для официального описания места. В разговоре обычно говорят near.']
  ];

  // Test the role or consequence of the expression in a fresh situation.
  // Never construct a distractor from an unrelated dictionary definition.
  const situations = new Map([
    ['can you', ['Your bag is too heavy.', 'Как попросить друга помочь тебе?',
      'Can you carry my bag?', 'Can I carry your bag?',
      'Can you…? — просьба к другу. Can I…? — ты сам предлагаешь помощь.']],
    ['could you', ['You need a pen.', 'Как вежливо попросить ручку у коллеги?',
      'Could you lend me a pen?', 'Could I lend you a pen?',
      'Could you lend me…? — просьба дать ручку. Could I lend you…? — предложение дать свою ручку.']],
    ['need to', ['The last bus leaves in two minutes.', 'Какая фраза передаёт срочность?',
      'We need to leave now.', 'We can leave later.',
      'Need to выражает необходимость. Can leave later означает, что ещё есть время.']],
    ['have to', ['Entry is free today.', 'Что скажешь другу о билетах?',
      "We don't have to pay.", "We mustn't pay.",
      'Don’t have to означает, что платить необязательно. Mustn’t выражает запрет.']],
    ['used to', ['I used to take the bus, but now I walk.', 'Как человек добирается сейчас?',
      'On foot.', 'By bus.', 'Used to + глагол описывает прежнюю привычку. Now отмечает перемену.']],
    ['at least', ['You need at least three players.', 'Для какой команды игроков достаточно?',
      'Four players.', 'Two players.', 'At least задаёт минимум. Три и больше подходят.']],
    ['running out of', ["We're running out of water.", 'Сколько воды осталось?',
      'Very little.', 'None at all.', 'Running out означает, что запас подходит к концу. Have run out — он уже исчерпан.']],
    ['let me', ['Your friend is carrying three boxes.', 'Как предложить свою помощь?',
      'Let me take one.', 'Let me give you another one.', 'Let me take one — ты предлагаешь взять одну коробку. Another one добавила бы ещё одну.']]
  ]);

  function makeQuiz(key, set, rank, focus) {
    if (set) {
      const [meaning, opposite, wrong, why, formal, casual, style] = contrasts.get(set[0]);
      const prompts = ['Как перевести реплику?', 'Какой вариант передаёт смысл проще?',
        'В какой фразе сохранён исходный смысл?', 'Как это сказать в разговоре с другом?',
        'Какой вариант звучит более официально?', 'Как передать мысль в официальном письме?',
        'Какую формулировку скорее услышишь в непринуждённом разговоре?'];
      const relaxed = rank === 3 || rank === 6;
      const pair = rank === 0 ? [meaning, opposite] : rank < 3 ? [set[rank], wrong]
        : relaxed ? [casual, formal] : [formal, casual];
      return { prompt: prompts[rank], pair, why: rank < 3 ? why : style };
    }
    if (rank >= 3) {
      const vocabulary = ' ' + key.replace(/[^a-z]+/g, ' ') + ' ';
      const pair = registers.find(([phrase]) => vocabulary.includes(' ' + phrase + ' '));
      if (pair) {
        const [phrase, formal, casual, why] = pair;
        const relaxed = rank === 3 || rank === 6;
        const prompt = '«' + phrase + '» · Что звучит ' + (relaxed ? 'разговорнее?' : 'официальнее?');
        return { prompt, pair: relaxed ? [casual, formal] : [formal, casual], why };
      }
    }
    const situation = focus && situations.get(normalize(focus.text));
    if (!situation) return null;
    const [context, prompt, answer, other, why] = situation;
    return { context, prompt, pair: [answer, other], why };
  }
  // [pattern, teaching level, gloss, usage, optional simpler wording]
  // Only substitute complete, unambiguous spans. Explanations can cover
  // structures for which a context-free replacement would be misleading.
  const rules = [
    [/it's been a while since/i, 'B1', 'уже давно не', 'После since называют событие в прошлом. It’s been a while since we met — мы давно не виделись.'],
    [/bitten off more than (?:we|you|they|i) can chew/i, 'B2', 'взяться за непосильное дело', 'Сравни taken on too much. Образ с едой придаёт фразе разговорный оттенок и часто выражает сожаление.', 'taken on too much'],
    [/running out of/i, 'B1', 'запас подходит к концу', 'Что-то ещё осталось. Have run out of означает, что запас уже исчерпан.'],
    [/lend me a hand/i, 'B1', 'помоги мне', 'В дружеской просьбе hand означает помощь. Нейтральный вариант — help me.', 'help me'],
    [/keep(?:ing)? an eye on/i, 'B1', 'присматривать', 'Присматривать за кем-то или чем-то. Более официально — monitor.'],
    [/would appreciate it if/i, 'C1', 'был бы признателен, если бы', 'Вежливая просьба, часто в письме. Would смягчает тон.'],
    [/had (?:we|he|she|they) (?:known|left|seen|heard)/i, 'C1', 'если бы тогда', 'Книжная инверсия в условии о прошлом. Had we left соответствует If we had left.'],
    [/remain seated/i, 'B2', 'оставаться на месте сидя', 'Так просят не вставать. Stay seated звучит проще.', 'stay seated'],
    [/a shortage of/i, 'B2', 'нехватка', 'После of указывают, чего не хватает. В разговоре можно сказать not enough.'],
    [/can't figure out/i, 'B1', 'не получается разобраться', 'После can’t ставим глагол без to. Figure out означает понять после раздумий.', 'cannot understand'],
    [/figure out/i, 'B1', 'разобраться, понять', 'С местоимением меняется порядок слов. Скажи figure it out.', 'understand'],
    [/what's going on/i, 'B1', 'что происходит', 'Здесь what’s = what is. Going on описывает происходящее сейчас.', 'what is happening'],
    [/have no idea/i, 'A2', 'понятия не иметь', 'No усиливает отрицание. Сравни I don’t know и I have no idea.'],
    [/get out of here/i, 'B1', 'уйти отсюда', 'Восклицание Get out of here! может также выражать недоверие.'],
    [/it's up to you/i, 'B1', 'решать тебе', 'Так передают собеседнику право выбора. Сравни It’s up to me — решать мне.'],
    [/right back/i, 'A2', 'сразу обратно', 'В обещании I’ll be right back слово right показывает, что вернутся очень скоро.'],
    [/until/i, 'A2', 'до, пока не', 'В русском «пока не» есть отрицание. В английском положительное действие после until обычно обходится без not. Wait until I come back.'],
    [/what if/i, 'B1', 'а что, если', 'Предложи вариант или вырази опасение. What if we get lost?'],
    [/as long as/i, 'B1', 'пока или при условии, что', 'Проверь, о чём речь — о длительности или об условии. You can stay as long as you like.'],
    [/let me/i, 'A2', 'позволь мне', 'После let me идёт глагол без to. Let me help.'],
    [/have got to(?= [a-z])/i, 'B1', 'нужно, придётся', 'Часто звучит как gotta. I have got to go — мне пора.', 'have to'],
    [/have to(?= [a-z])/i, 'A2', 'нужно, приходится', 'В отрицании don’t have to означает, что делать что-то необязательно.'],
    [/used to(?= [a-z])/i, 'B1', 'раньше или привыкнуть к', 'I used to live here — раньше я жил здесь. В I’m used to living here речь о привычке сейчас.'],
    [/(?:i'm|we're|you're|they're|i am|we are|you are|they are) going to(?= (?:go|be|do|find|make|take|leave|try|help|tell|see|get|say|ask|look|need|have|stay|give|wait)\b)/i, 'A2', 'собираться что-то сделать', 'Be going to + глагол выражает намерение или прогноз. В разговоре going to часто звучит как gonna.'],
    [/(?:i'm|we're|you're|they're|i am|we are|you are|they are|he is|she is|it is) (?:going|doing|looking|watching|running|talking|trying|waiting|coming|working|getting|leaving|taking|playing|making|walking|reading|thinking|listening|telling|asking|speaking|saying|writing|learning|helping)\b/i, 'A2', 'действие в процессе', 'В Present Continuous за am, is или are идёт форма на -ing. Это может быть и договорённость на будущее.'],
    [/(?:i've|we've|you've|they've|i have|we have|you have|they have|she has|he has) (?:already |just |never )?(?:been|seen|done|lost|made|gone|found|heard|told|taken|come|left|forgotten|met|[a-z]{3,}ed)\b/i, 'B1', 'Present Perfect', 'Have или has + третья форма глагола. Ищи связь с настоящим — опыт, результат или продолжающуюся ситуацию.'],
    [/(?:can|could) you(?= [a-z])/i, 'A2', 'можешь или не мог бы ты', 'В просьбах could звучит мягче, чем can. Could you help me?'],
    [/(?:shouldn't|wouldn't|couldn't|mustn't)/i, 'A2', 'отрицание с модальным глаголом', 'Shouldn’t — не стоит, wouldn’t — не стал бы, couldn’t — не мог, mustn’t — нельзя.'],
    [/you'd better/i, 'B2', 'тебе лучше', 'Здесь ’d означает had. После had better ставь глагол без to. Совет может звучать как предупреждение.'],
    [/i wish/i, 'B2', 'хотелось бы', 'I wish I knew — жаль, что я не знаю. I wish I had known — жаль, что я не знал тогда.'],
    [/as soon as/i, 'B1', 'как только', 'О будущем после as soon as обычно говорят в настоящем. I’ll call as soon as I arrive.'],
    [/even though/i, 'B2', 'хотя, несмотря на то что', 'Подчёркивает контраст с реальным фактом. Even if вводит условие.'],
    [/in spite of/i, 'B2', 'несмотря на', 'Дальше ставим существительное или форму на -ing. In spite of the rain.'],
    [/in order to/i, 'B1', 'чтобы', 'Показывает цель действия. В разговоре часто достаточно одного to.', 'to'],
    [/at the moment/i, 'A2', 'сейчас', 'Обозначает текущий момент. Не путай с in a moment — через мгновение.', 'now'],
    [/right now/i, 'A2', 'прямо сейчас', 'Right усиливает now и подчёркивает срочность.', 'now'],
    [/a lot of/i, 'A2', 'много', 'Подходит и для a lot of people, и для a lot of time.'],
    [/because of/i, 'A2', 'из-за, благодаря', 'После because of идёт существительное. После because нужна целая мысль.'],
    [/look forward to/i, 'B1', 'ждать с нетерпением', 'To здесь предлог. Скажи I look forward to seeing you.'],
    [/ran out of/i, 'B1', 'закончились запасы', 'We ran out of time означает, что у нас кончилось время. Run → ran → run.'],
    [/give up/i, 'B1', 'сдаться, бросить', 'Можно сказать give up trying — перестать пытаться.'],
    [/keep (?:going|trying)/i, 'A2', 'продолжай', 'Keep + глагол на -ing означает продолжение действия.'],
    [/find out/i, 'B1', 'узнать, выяснить', 'Find out относится к информации, а find часто к потерянной вещи.'],
    [/take care of/i, 'B1', 'позаботиться о', 'После of назови человека или дело. I’ll take care of it.'],
    [/put up with/i, 'B2', 'мириться с, терпеть', 'Все три слова идут вместе. I can’t put up with it.'],
    [/by the way/i, 'A2', 'кстати', 'Вводит новую тему или попутное замечание.'],
    [/it turns out/i, 'B2', 'оказывается', 'Вводит неожиданное открытие. В прошедшем времени — it turned out.'],
    [/would rather/i, 'B2', 'предпочёл бы', 'При одном действующем лице дальше идёт глагол без to. I’d rather stay.'],
    [/(?:should|could|would|might|must) have(?= [a-z])/i, 'B2', 'модальный глагол + have', 'Перед причастием это взгляд в прошлое. Should have gone — стоило уйти. Might have gone — возможно, ушёл.'],
    [/if only/i, 'C1', 'если бы только', 'Часто передаёт сожаление. If only I had known — если бы я тогда знал.'],
    [/were it not for/i, 'C2', 'если бы не', 'Книжная инверсия вместо if it were not for.', 'if it were not for'],
    [/had I known/i, 'C1', 'если бы я знал тогда', 'В начале условия had занимает место перед I. Сравни If I had known.'],
    [/would you mind/i, 'B1', 'вы не против', 'Вежливая просьба. Would you mind waiting? Ответ No, not at all означает согласие.'],
    [/would like to/i, 'A2', 'хотел бы', 'Вежливее, чем want to. После to идёт начальная форма глагола.'],
    [/need to/i, 'A2', 'нужно', 'После need to ставим начальную форму. We need to leave.'],
    [/want to/i, 'A1', 'хотеть', 'После want to называем действие. I want to stay.'],
    [/let's/i, 'A1', 'давай, давайте', 'Предложение сделать что-то вместе. Let’s go!'],
    [/there (?:is|are)/i, 'A1', 'есть, имеется', 'There is a door — одна дверь. There are two doors — две двери.'],
    [/don't/i, 'A1', 'не', 'Do not сокращается до don’t. В начале команды это запрет. Don’t move!', 'do not'],
    [/doesn't/i, 'A2', 'не', 'После doesn’t глагол теряет окончание -s. She doesn’t know.', 'does not'],
    [/didn't/i, 'A2', 'отрицание в прошлом', 'Прошедшее время уже выражено в did. I didn’t go, хотя утвердительно I went.', 'did not'],
    [/can't/i, 'A1', 'не могу, нельзя', 'Can’t = cannot. Дальше идёт глагол без to.', 'cannot'],
    [/won't/i, 'A2', 'не буду', 'Won’t = will not. Может обозначать отказ или прогноз.', 'will not'],
    [/i'm/i, 'A1', 'я + am', 'I’m = I am. I’m ready — я готов.', 'I am'],
    [/you're/i, 'A1', 'ты или вы + are', 'You’re = you are. Your означает «твой» или «ваш».', 'you are'],
    [/we're/i, 'A1', 'мы + are', 'We’re = we are. We’re here — мы здесь.', 'we are'],
    [/they're/i, 'A1', 'они + are', 'They’re = they are. Сравни their — их, there — там.', 'they are'],
    [/i'll/i, 'A2', 'я буду', 'I’ll = I will. Часто так выражают решение или обещание.', 'I will'],
    [/i've/i, 'A2', 'я + have', 'I’ve = I have. В I’ve seen it важен опыт к настоящему моменту.', 'I have'],
    [/gonna(?= [a-z])/i, 'B1', 'собираться что-то сделать', 'Разговорное произношение going to перед глаголом.', 'going to'],
    [/wanna(?= [a-z])/i, 'B1', 'хотеть', 'Разговорное произношение want to перед глаголом.', 'want to'],
    [/immediately/i, 'B1', 'немедленно', 'Наречие отвечает на вопрос «когда?».', 'right away'],
    [/approximately/i, 'B2', 'приблизительно', 'Перед числом в разговоре часто используют about.', 'about'],
    [/locate/i, 'B2', 'найти, определить местоположение', 'В заданиях locate указывает, что нужно выяснить, где находится цель.', 'find'],
    [/obtain/i, 'B2', 'получить, добыть', 'Более формальное слово для get. Obtain permission — получить разрешение.', 'get'],
    [/assist/i, 'B2', 'помочь', 'Assist someone with something — помочь кому-то с чем-то.', 'help'],
    [/in the vicinity of/i, 'C1', 'поблизости от', 'Формальное обозначение места. В разговоре часто говорят near.', 'near'],
    [/prior to/i, 'B2', 'до, перед', 'Формальный вариант before. Prior to departure — до отправления.', 'before'],
    [/due to/i, 'B2', 'из-за или по расписанию', 'Due to rain — из-за дождя. The train is due to arrive — поезд должен прибыть.'],
    [/at least/i, 'A2', 'по крайней мере, не меньше', 'Перед числом задаёт минимум. At least two — два или больше.'],
    [/make sure/i, 'B1', 'убедиться, проследить', 'После make sure назови, что важно проверить. Make sure the door is locked.'],
    [/no longer/i, 'B1', 'больше не', 'Отрицание уже есть в no longer. We no longer live here — мы здесь больше не живём.'],
    [/instead of/i, 'B1', 'вместо', 'Используй существительное или форму на -ing. Instead of waiting — вместо того чтобы ждать.'],
    [/nevertheless/i, 'C1', 'тем не менее', 'Указывает на контраст с предыдущей мыслью.', 'even so'],
    [/regardless of/i, 'B2', 'независимо от', 'После of можно поставить существительное или whether с предложением.']
  ].map(([pattern, level, meaning, note, simpler]) => ({
    pattern: new RegExp("(?<![a-z'-])(?:" + pattern.source + ")(?![a-z'-])", 'gi'),
    level, meaning, note, simpler
  }));

  const normalize = value => value.trim().replace(/[‘’]/g, "'").replace(/\s+/g, ' ').toLowerCase();
  const wordPattern = /[a-z]+(?:['’\-][a-z]+)*/gi;

  function analyze(source, level) {
    const rank = levels.indexOf(level);
    const plain = source.replace(/[‘’]/g, "'");
    const key = normalize(source);
    const hits = [];
    const occupied = new Uint8Array(source.length);
    for (const rule of rules) {
      for (const match of plain.matchAll(rule.pattern)) {
        const start = match.index, end = start + match[0].length;
        if (!occupied.subarray(start, end).includes(1)) {
          occupied.fill(1, start, end);
          hits.push({ ...rule, start, end, text: source.slice(start, end) });
        }
      }
    }
    hits.sort((a, b) => a.start - b.start);
    let alternative = source;
    const set = readings.find(row => normalize(row[0]) === key);
    if (set && rank >= 0 && rank < 6) alternative = set[rank + 1];
    else if (rank >= 0 && rank < 6) {
      for (const hit of [...hits].reverse()) {
        if (!hit.simpler || (rank > 1 && levels.indexOf(hit.level) < rank) || /^[A-Z]+$/.test(hit.text)) continue;
        // Expanding "Don't you …?" in place would give the wrong word order.
        if (/n't$/i.test(plain.slice(hit.start, hit.end)) &&
            /^ (?:you|he|she|it|I|we|they|there)\b/i.test(plain.slice(hit.end))) continue;
        const replacement = /^[A-Z]/.test(hit.text) ? hit.simpler[0].toUpperCase() + hit.simpler.slice(1) : hit.simpler;
        alternative = alternative.slice(0, hit.start) + replacement + alternative.slice(hit.end);
      }
      if (rank <= 1) {
        // A longer grammar match may already occupy the contracted subject.
        alternative = alternative.replace(/\b(I|we|you|they)['’](m|re|ve|ll)\b/gi, (original, who, verb) => {
          const full = { m: 'am', re: 'are', ve: 'have', ll: 'will' }[verb.toLowerCase()];
          if ((full === 'am' && !/^i$/i.test(who)) || (full === 'are' && /^i$/i.test(who))) return original;
          return who + ' ' + full;
        });
      }
    }
    const words = [...source.matchAll(wordPattern)].map(m => ({
      start: m.index, end: m.index + m[0].length, text: m[0]
    }));
    const byLevel = [...hits].sort((a, b) =>
      Math.abs(levels.indexOf(a.level) - rank) - Math.abs(levels.indexOf(b.level) - rank));
    const focus = byLevel[0] || words.reduce((best, word) =>
      !best || word.text.length > best.text.length ? word : best, null);
    const quiz = makeQuiz(key, set, rank, focus);
    return { source, curated: !!set, words, hits, focus, quiz, prompt: quiz?.prompt, alternative: alternative === source ? '' : alternative };
  }

  function mask(source, focus) {
    // Hide every occurrence, including repetitions after a speaker change.
    const escaped = focus.text.replace(/[.*+?^${}()|[\]\\]/g, char => '\\' + char).replace(/['’]/g, "['’]").replace(/\s+/g, '\\s+');
    const pattern = new RegExp("(?<![a-z'’-])" + escaped + "(?![a-z'’-])", 'gi');
    const hidden = source.replace(pattern, '_____');
    return hidden === source ? source.slice(0, focus.start) + '_____' + source.slice(focus.end) : hidden;
  }

  const api = { analyze, levels, normalize, mask };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.EnglishLesson = api;
})(globalThis);
