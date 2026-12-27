'use strict';
// Original learning examples. Identifiers remain stable when wording changes.
(function(root) {
  const entries = [
    [/software/,'software','noun',[
      ['programs',/./,'программное обеспечение','The programs that make a computer work.','We use this software to edit videos.','Мы используем эту программу для монтажа видео.','install software','Software is uncountable. For a single item, say a program or a piece of software.','programs / applications']
    ]],
    [/run(?:s|ning)? out of|ran out of/, 'run out of', 'phrasal verb', [
      ['supply',/./,'заканчиваться, исчерпать запас','There is little or none left.','We are running out of water.','У нас заканчивается вода.','run out of time','Running out means there is still some left. Have run out means there is none left.','be running low on / exhaust a supply']
    ]],
    [/turn(?:s|ed|ing)? (?:it |them |him |her |the (?:music|volume|offer) )?down/, 'turn down','phrasal verb',[
      ['volume',/\b(music|sound|radio|loud|volume|noise|tv|hear|quiet|noisy|speaker|sleep)\b/,'сделать тише','Make the sound quieter.','Please turn the radio down.','Пожалуйста, сделай радио потише.','turn the volume down','A pronoun goes in the middle. Say turn it down.','lower the volume'],
      ['refuse',/\b(offer|invitation|request|opportunity|job|proposal|date|refused|declined|salary)\b/,'отказаться, отклонить','Say no to an offer.','She turned the job down.','Она отказалась от работы.','turn down an offer','Decline sounds more formal. Reject can sound stronger.','decline / reject']
    ]],
    [/bats?/,'bat','noun',[
      ['animal',/\b(fly|flew|flying|wings?|cave|animal|roof|night|mammal)\b/,'летучая мышь','A small animal that can fly.','A bat flew out of the cave.','Из пещеры вылетела летучая мышь.','a colony of bats','Bats are mammals.','flying mammal'],
      ['sport',/\b(ball|baseball|cricket|swing|hit|pitch|team)\b/,'бита','A stick used to hit a ball.','The player picked up his bat.','Игрок взял биту.','a baseball bat','In cricket a bat has a flat side.','baseball bat / cricket bat']
    ]],
    [/banks?/, 'bank','noun',[
      ['money',/\b(branch|loan|cash|pay|paid|money|credit|card|deposit|account|savings|dollars|wallet|finance|mortgage)\b/,'банк','A place that keeps your money.','I put my savings in the bank.','Я положил сбережения в банк.','open a bank account','A branch is a local office of a bank.','financial institution'],
      ['river',/\b(river|water|stream|boat|canal|swim|fishing|fish|lake|flood|sat|shore|canoe)\b/,'берег реки','The land beside a river.','A small boat lay by the bank.','У берега стояла лодка.','the far bank','Bank usually refers to a river. Shore is common for seas and lakes.','riverbank']
    ]],
    [/record/, 'record','noun / verb',[
      ['verb',/\b(to|will|can|please|must|we|they|i|you|should|could) record\b|^record (it|the|your|this)\b/,'записывать','Save sound or pictures.','Can you record the concert?','Можешь записать концерт?','record a message','The verb is stressed on the second syllable.','capture / document'],
      ['noun',/\b(a|the|our|new|world|your|my|his|her) record\b/,'запись, рекорд','A saved account or a best result.','That is a new world record.','Это новый мировой рекорд.','break a record','The noun is stressed on the first syllable.','best performance / written account']
    ]],
    [/read/, 'read','verb',[
      ['past',/\b(yesterday|ago|last (night|week|month|year)|(?:had|has|have|already|just) read)\b/,'читал, прочитал','You did it before now.','I read your note yesterday.','Я прочитал твою записку вчера.','have already read','The past tense sounds like red.','read through / peruse'],
      ['present',/\b(every|usually|often|always|never|will|please|today|can|to)\b/,'читать','Look at words and understand them.','I read for ten minutes every day.','Я читаю десять минут каждый день.','read aloud','The present tense sounds like reed.','read through / peruse']
    ]],
    [/schedules?/, 'schedule','noun',[
      ['plan',/./,'расписание, график','A plan with times.','Our train is ahead of schedule.','Наш поезд идёт с опережением графика.','ahead of schedule','Timetable is common for public transport in Britain.','timetable / itinerary']
    ]],
    [/roommates?/, 'roommate','noun',[
      ['person',/./,'сосед по комнате или квартире','Someone who lives with you.','My roommate is away this week.','На этой неделе моего соседа нет дома.','share a room','In the US a roommate may have a separate bedroom. In Britain flatmate is common for a shared flat.','flatmate / housemate']
    ]],
    [/give(?:s|n)? up|gave up|giving up/,'give up','phrasal verb',[
      ['stop',/./,'сдаться, бросить','Stop trying or doing something.','Do not give up just yet.','Пока не сдавайся.','give up trying','Use an -ing form after give up when naming the activity.','quit / abandon an attempt']
    ]],
    [/keep(?:ing)? an eye on|kept an eye on/,'keep an eye on','idiom',[
      ['watch',/./,'присмотреть за','Watch someone or something.','Keep an eye on my bag.','Присмотри за моей сумкой.','keep an eye on things','Monitor is more formal and suggests systematic attention.','watch / monitor']
    ]],
    [/(?:can|could) you/,'can you','question',[
      ['ask',/./,'можешь или не мог бы ты','Ask if someone can do something.','Can you hold this for me?','Подержишь это для меня?','Can you help me?','Could you sounds softer in a request. Can you can also ask about ability.','Could you…? / Would you mind…?']
    ]],
    [/figures? out|figured out|figuring out|figure it out/,'figure out','phrasal verb',[
      ['solve',/./,'разобраться, понять','Find the answer.','We can figure it out together.','Мы можем решить это вместе.','figure it out','Place it between the verb and the particle. Work out is also common in British English.','work out / determine']
    ]],
    [/a while/,'a while','noun phrase',[
      ['time',/./,'некоторое время','A period of time.','Stay here for a while.','Побудь здесь немного.','for a while','A while follows for. Awhile is an adverb meaning for a short time.','a little while / some time']
    ]],
    [/right/, 'right', 'adjective / adverb',[
      ['direction',/\b(turn|left|street|side|road|corner|go)\b/,'направо, справа','On the side opposite left.','Turn right at the lights.','Поверни направо у светофора.','on the right','On your right describes a position. Turn right gives a direction.','to the right'],
      ['correct',/\b(are|is|was|were|answer|that|got|you.re|that.s)\b/,'верно, прав','Correct or true.','You were right about the key.','Ты был прав насчёт ключа.','get it right','You were right concedes a point to the other speaker.','correct / accurate']
    ]],
    [/picks? (?:it |me |you )?up|picked (?:it |me |you )?up/,'pick up','phrasal verb',[
      ['ride',/\b(car|drive|station|airport|bus|me|you|taxi)\b/,'заехать за кем-то','Go and get someone.','Pick me up at six.','Заедь за мной в шесть.','pick someone up','Collect is often used for this in British English.','collect'],
      ['lift',/\b(floor|ground|dropped|bag|box|keys|coin)\b/,'поднять','Lift something.','I dropped a coin and picked it up.','Я уронил монету и поднял её.','pick it up','The object pronoun goes before up.','lift']
    ]]
  ];
  const ipa = {
    'software.programs':['ˈsɒft.weə','ˈsɔːft.wer'],
    'schedule.plan':['ˈʃedjuːl','ˈskedʒuːl'], 'roommate.person':['ˈruːmmeɪt','ˈruːmmeɪt'],
    'read.past':['red','red'], 'read.present':['riːd','riːd'],
    'record.verb':['rɪˈkɔːd','rɪˈkɔːrd'], 'record.noun':['ˈrekɔːd','ˈrekərd'],
    bat:['bæt','bæt'], bank:['bæŋk','bæŋk'], 'turn down':['tɜːn daʊn','tɝːn daʊn'],
    'run out of':['rʌn aʊt əv','rʌn aʊt əv'], 'give up':['ɡɪv ʌp','ɡɪv ʌp'],
    right:['raɪt','raɪt'], 'pick up':['pɪk ʌp','pɪk ʌp']
  };
  function find(source,history=[]) {
    const plain = source.toLowerCase().replace(/’/g,"'");
    const result = [];
    for (const [pattern,lemma,pos,rows] of entries) {
      for (const match of plain.matchAll(new RegExp('\\b(?:'+pattern.source+')\\b','g'))) {
        const start = match.index, end = start+match[0].length;
        if (result.some(r=>start<r.end && end>r.start)) continue;
        const text = source.slice(start,end);
        const choices = rows.map(([id,cue,meaning,gloss,example,translation,chunk,usage,synonyms])=>{
          const senseId = lemma+'.'+id;
          const part = lemma==='record'?id:pos;
          return {start,end,text,lemma,part,senseId,meaning,gloss,example,translation,chunk,usage,synonyms,
            ipa:ipa[senseId] || ipa[lemma],cue};
        });
        let chosen = null;
        for (const line of [plain,...history.slice(-10).reverse()]) {
          const hits = choices.filter(c=>c.cue.test(line.toLowerCase()));
          if (hits.length) { if (hits.length === 1) chosen = hits[0]; break; }
          if (['read','record','right'].includes(lemma)) break;
        }
        result.push({...chosen,start,end,text,lemma,part:chosen?.part || pos,choices});
      }
    }
    return result.sort((a,b)=>a.start-b.start);
  }
  const api = {find};
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.WordSenses = api;
})(globalThis);
