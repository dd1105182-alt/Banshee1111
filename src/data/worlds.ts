import type { WorldSchema } from '../types/index.ts';

export const WORLD_IMAGES = {
  ashmoor: '/src/assets/images/world_ashmoor_1797792604123.jpg',
  frosthold: '/src/assets/images/world_frosthold_1797792604412.jpg',
  spire: '/src/assets/images/world_sunless_spire_1797792604506.jpg',
  protagonist: '/src/assets/images/portrait_protagonist_1797792605124.jpg',
  warden: '/src/assets/images/portrait_npc_warden_1797792605455.jpg',
} as const;

export const SEED_WORLDS: WorldSchema[] = [
  {
    id: 'ashmoor',
    title: 'Пепельная Гавань',
    subtitle: 'Туманный порт на краю старой империи',
    genre: 'Тёмное фэнтези',
    description:
      'Сырой приморский город с готическими шпилями, латунными фонарями, тайными сделками портовой стражи и контрабандой реликвий. Каждое слово на мокрой мостовой имеет цену.',
    backdropUrl: WORLD_IMAGES.ashmoor,
    accentTone: '#c99d56',
    calendarName: 'Летоисчисление Прилива',
    months: ['Туманник', 'Сольц', 'Пепловой', 'Штормовей', 'Затишье', 'Сумрачник'],
    defaultLocation: 'old_wharf',
    worldParams: [
      {
        key: 'origin',
        label: 'Происхождение',
        description: 'Где прошла юность персонажа и какие связи у него остались.',
        options: [
          { id: 'harbor_rat', label: 'Портовый квартал', summary: 'Знает тайные проходы и сленг лодочников.', bonus: '+1 Ловкость' },
          { id: 'archivist', label: 'Книжный приказ', summary: 'Привык к шифрам, печатям и долговым распискам.', bonus: '+1 Разум' },
          { id: 'watch_veteran', label: 'Бывший дозорный', summary: 'Сохранил связи в ночных патрулях гавани.', bonus: '+1 Стойкость' },
        ],
      },
      {
        key: 'mark',
        label: 'Примета судьбы',
        description: 'Обстоятельство, из-за которого город запомнит ваше имя.',
        options: [
          { id: 'debt', label: 'Непогашенный вексель', summary: 'Гильдия Счёта ждёт ответа до новолуния.' },
          { id: 'oath', label: 'Сломанная клятва', summary: 'Кто-то из старых союзников ищет встречи.' },
          { id: 'signet', label: 'Чужая печать', summary: 'В подкладке плаща спрятан латунный перстень.' },
        ],
      },
    ],
    stats: [
      { key: 'strength', name: 'Сила', min: 1, max: 10, defaultValue: 3, description: 'Натиск, взлом, удержание позиции.' },
      { key: 'agility', name: 'Ловкость', min: 1, max: 10, defaultValue: 4, description: 'Тихий шаг, реакция, работа с клинком.' },
      { key: 'mind', name: 'Разум', min: 1, max: 10, defaultValue: 5, description: 'Дедукция, языки, память о деталях.' },
      { key: 'will', name: 'Воля', min: 1, max: 10, defaultValue: 4, description: 'Хладнокровие, сопротивление страху.' },
      { key: 'presence', name: 'Влияние', min: 1, max: 10, defaultValue: 3, description: 'Убеждение, торг, умение держать взгляд.' },
    ],
    statPointsBudget: 5,
    skills: [
      { key: 'blade', name: 'Клинки', statKey: 'agility', description: 'Бой коротким оружием и парирование.' },
      { key: 'stealth', name: 'Скрытность', statKey: 'agility', description: 'Передвижение в тени и наблюдение.' },
      { key: 'deduction', name: 'Дознание', statKey: 'mind', description: 'Поиск улик и сопоставление лжи.' },
      { key: 'lore', name: 'Архивы', statKey: 'mind', description: 'Старые хроники, печати, гербы.' },
      { key: 'persuasion', name: 'Уговор', statKey: 'presence', description: 'Смягчение тона, сделки, блеф.' },
      { key: 'endurance', name: 'Выдержка', statKey: 'will', description: 'Переносимость холода, боли и бессонницы.' },
    ],
    skillPointsBudget: 6,
    equipmentOptions: {
      head: [
        { id: 'h1', name: 'Капюшон дорожного плаща', slot: 'head', description: 'Прячет лицо от дождя и чужих взглядов.' },
        { id: 'h2', name: 'Шерстяная беретка писаря', slot: 'head', description: 'Тёплая и неприметная.' },
      ],
      trinkets: [
        { id: 't1', name: 'Латунный компас без крышки', slot: 'trinkets', description: 'Стрелка едва заметно дрожит рядом с морской солью.' },
        { id: 't2', name: 'Связка отмычек в холстине', slot: 'trinkets', description: 'Тонкая сталь, смазанная тюленьим жиром.' },
      ],
      outer: [
        { id: 'o1', name: 'Тёмный шерстяной плащ с застёжкой', slot: 'outer', description: 'Пропитан воском, держит сырой бриз.' },
        { id: 'o2', name: 'Кожаное пальто портового курьера', slot: 'outer', description: 'Потёртое на плечах, с глубокими карманами.' },
      ],
      torso: [
        { id: 'tr1', name: 'Льняная рубаха и суконный жилет', slot: 'torso', description: 'Удобный крой для долгой ходьбы.' },
        { id: 'tr2', name: 'Стёганый поддоспешник', slot: 'torso', description: 'Гасит скользящий удар ножом.', modifier: '+1 защита' },
      ],
      hands: [
        { id: 'ha1', name: 'Кожаные перчатки без пальцев', slot: 'hands', description: 'Удобно держать перо и рукоять.' },
        { id: 'ha2', name: 'Тёмные наручи с ремешками', slot: 'hands', description: 'Защищают запястья от холода и верёвок.' },
      ],
      under: [
        { id: 'u1', name: 'Грубая полотняная нижняя рубаха', slot: 'under', description: 'Дышит в сырую погоду.' },
      ],
      legs: [
        { id: 'l1', name: 'Тёмные суконные штаны', slot: 'legs', description: 'Прошиты двойным швом на коленях.' },
        { id: 'l2', name: 'Походные бриджи с ремнём', slot: 'legs', description: 'Не стесняют шаг по скользким лестницам.' },
      ],
      feet: [
        { id: 'f1', name: 'Высокие сапоги на толстой подошве', slot: 'feet', description: 'Не промокают на мокрой брусчатке.' },
        { id: 'f2', name: 'Мягкие ботинки со шнуровкой', slot: 'feet', description: 'Тихие на деревянных мостках.' },
      ],
      held: [
        { id: 'he1', name: 'Тонкий кинжал и записная книжка', slot: 'held', description: 'Оружие крайнего случая и память в чернилах.' },
        { id: 'he2', name: 'Штормовой фонарь с латунной решёткой', slot: 'held', description: 'Ровное тёплое пламя даже на ветру.' },
      ],
    },
    resources: [
      { key: 'stamina', name: 'Силы', unit: 'ед.', min: 0, max: 10, initial: 8, description: 'Запас дыхания и мышечной выносливости.' },
      { key: 'focus', name: 'Ясность', unit: 'ед.', min: 0, max: 8, initial: 6, description: 'Способность сохранять трезвый расчёт.' },
      { key: 'silver', name: 'Серебро', unit: 'мар.', min: 0, max: 500, initial: 42, description: 'Ходовая монета гавани.' },
      { key: 'reputation', name: 'Доверие', unit: 'ед.', min: 0, max: 10, initial: 4, description: 'Как охотно городские говорят с вами.' },
    ],
    techniques: [
      { id: 'tq1', name: 'Холодный взгляд', category: 'Переговоры', cost: '1 Ясность', description: 'Сбивает собеседника с привычной лжи и даёт подсказку о мотиве.' },
      { id: 'tq2', name: 'Шаг вдоль стены', category: 'Скрытность', cost: '1 Силы', description: 'Позволяет пройти мимо одиночного часового в тумане.' },
      { id: 'tq3', name: 'Удар под плащ', category: 'Бой', cost: '2 Силы', description: 'Быстрая контратака коротким клинком в тесном переулке.' },
      { id: 'tq4', name: 'Чтение печати', category: 'Знания', cost: '1 Ясность', description: 'Мгновенно определяет поддельный сургуч и гильдию-отправителя.' },
      { id: 'tq5', name: 'Глухая защита', category: 'Бой', cost: '1 Силы', description: 'Снижает тяжесть следующей раны на одну ступень.' },
      { id: 'tq6', name: 'Двойная запись', category: 'Знания', cost: '0', description: 'Безупречно запоминает имена, суммы и маршруты за текущую сцену.' },
    ],
    startingQuests: [
      { id: 'q1', title: 'Долг смотрителя', hook: 'Начальник причала Томас просит забрать сундук с реестрами из закрытой таможни до рассвета.', difficulty: 'Средняя' },
      { id: 'q2', title: 'Письмо без адреса', hook: 'В кармане вашего плаща оказался запечатанный конверт с запахом горького миндаля.', difficulty: 'Низкая' },
      { id: 'q3', title: 'Пропавший маячник', hook: 'Огонь на северном молу погас три ночи назад, но корабли продолжают заходить в бухту.', difficulty: 'Высокая' },
    ],
  },
  {
    id: 'frosthold',
    title: 'Холодный Предел',
    subtitle: 'Базальтовая цитадель в снежных перевалах',
    genre: 'Северное выживание',
    description:
      'Изолированная горная крепость, где тепло очага делится по спискам, а за воротами гуляют бураны и древние тропы. Каждая вылазка требует расчёта припасов и людей.',
    backdropUrl: WORLD_IMAGES.frosthold,
    accentTone: '#5fa3a3',
    calendarName: 'Счёт Зимовок',
    months: ['Ледоход', 'Вьюга', 'Северник', 'Оттепель', 'Туча', 'Замороз'],
    defaultLocation: 'gatehouse',
    worldParams: [
      {
        key: 'origin',
        label: 'Ремесло в крепости',
        description: 'Роль, благодаря которой вас пустили к общему столу.',
        options: [
          { id: 'scout', label: 'Проводник троп', summary: 'Читает наст и направление позёмки.' },
          { id: 'smith', label: 'Оружейный подмастерье', summary: 'Чинит сколы, топоры и железные замки.' },
          { id: 'healer', label: 'Травник лазарета', summary: 'Знает цену повязкам, спирту и жаропонижающим отварам.' },
        ],
      },
      {
        key: 'winter_oath',
        label: 'Зимний обет',
        description: 'Что удерживает вас на перевале.',
        options: [
          { id: 'brother', label: 'Поиск отряда', summary: 'Охотники не вернулись с хребта неделю назад.' },
          { id: 'ledger', label: 'Ревизия запасов', summary: 'Подозреваете, что кто-то уносит зерно за стену.' },
        ],
      },
    ],
    stats: [
      { key: 'strength', name: 'Телосложение', min: 1, max: 10, defaultValue: 4, description: 'Перенос груза и устойчивость к морозу.' },
      { key: 'agility', name: 'Сноровка', min: 1, max: 10, defaultValue: 4, description: 'Лыжи, верёвки, меткость.' },
      { key: 'mind', name: 'Расчёт', min: 1, max: 10, defaultValue: 4, description: 'Картография, ремонт, экономия дров.' },
      { key: 'will', name: 'Стойкость', min: 1, max: 10, defaultValue: 5, description: 'Держать рассудок в белой мгле.' },
    ],
    statPointsBudget: 4,
    skills: [
      { key: 'tracking', name: 'Следопытство', statKey: 'agility', description: 'Чтение старых следов на снегу.' },
      { key: 'medicine', name: 'Перевязка', statKey: 'mind', description: 'Помощь при обморожении и ранах.' },
      { key: 'melee', name: 'Топор и копьё', statKey: 'strength', description: 'Ближний бой на узкой тропе.' },
      { key: 'survival', name: 'Костёр и укрытие', statKey: 'will', description: 'Ночёвка без потери тепла.' },
    ],
    skillPointsBudget: 5,
    equipmentOptions: {
      head: [{ id: 'fh1', name: 'Меховая шапка с завязками', slot: 'head', description: 'Закрывает уши от ветра.' }],
      trinkets: [{ id: 'ft1', name: 'Огниво в роговом футляре', slot: 'trinkets', description: 'Не отсыревает в снегу.' }],
      outer: [{ id: 'fo1', name: 'Овчинный тулуп', slot: 'outer', description: 'Тяжёлый, но держит ночной мороз.' }],
      torso: [{ id: 'ftr1', name: 'Вязаный свитер грубой пряжи', slot: 'torso', description: 'Проверен тремя зимовками.' }],
      hands: [{ id: 'fha1', name: 'Двойные рукавицы из оленины', slot: 'hands', description: 'Сохраняют чувствительность пальцев.' }],
      under: [{ id: 'fu1', name: 'Тёплое шерстяное бельё', slot: 'under', description: 'Спасает на долгом переходе.' }],
      legs: [{ id: 'fl1', name: 'Стёганые штаны с кожаными вставками', slot: 'legs', description: 'Не рвутся о наст.' }],
      feet: [{ id: 'ff1', name: 'Унты с войлочными стельками', slot: 'feet', description: 'Тёплые даже в сугробах.' }],
      held: [{ id: 'fhe1', name: 'Походный топор и верёвка', slot: 'held', description: 'Инструмент и опора на скале.' }],
    },
    resources: [
      { key: 'warmth', name: 'Тепло', unit: 'ед.', min: 0, max: 10, initial: 8, description: 'Устойчивость к переохлаждению.' },
      { key: 'rations', name: 'Пайки', unit: 'дн.', min: 0, max: 20, initial: 5, description: 'Запас вяленого мяса и сухарей.' },
      { key: 'oil', name: 'Масло', unit: 'фл.', min: 0, max: 10, initial: 3, description: 'Топливо для ламп и растопки.' },
    ],
    techniques: [
      { id: 'ftq1', name: 'Укрытие в сугробе', category: 'Выживание', cost: '1 Тепло', description: 'Позволяет переждать пик бурана.' },
      { id: 'ftq2', name: 'Точный бросок топора', category: 'Бой', cost: '1 Пайок', description: 'Быстрая защита на средней дистанции.' },
      { id: 'ftq3', name: 'Счёт шагов в белизне', category: 'Ориентирование', cost: '0', description: 'Не даёт сбиться с маршрута в метели.' },
    ],
    startingQuests: [
      { id: 'fq1', title: 'Дым над переправой', hook: 'Наблюдатель заметил короткий столб серого дыма там, где не должно быть людей.', difficulty: 'Средняя' },
      { id: 'fq2', title: 'Замок на продовольственной башне', hook: 'Утром на воротах кладовой нашли свежие царапины от отмычек.', difficulty: 'Низкая' },
    ],
  },
  {
    id: 'sunless_spire',
    title: 'Погребённый Шпиль',
    subtitle: 'Древняя обсерватория под жёлтыми барханами',
    genre: 'Археологическая мистика',
    description:
      'Залы вырезанного в камне архива, где лучи полуденного солнца падают на бронзовые сферы и выцветшие таблицы. Здесь каждый спор решается знанием, а не мечом.',
    backdropUrl: WORLD_IMAGES.spire,
    accentTone: '#d4a45c',
    calendarName: 'Счёт Затмений',
    months: ['Песок', 'Пыль', 'Ярь', 'Тень', 'Зенит', 'Полночь'],
    defaultLocation: 'rotunda',
    worldParams: [
      {
        key: 'discipline',
        label: 'Специализация экспедиции',
        description: 'Ваш главный вклад в раскопки.',
        options: [
          { id: 'linguist', label: 'Переводчик таблиц', summary: 'Различает архаичные знаки созвездий.' },
          { id: 'mechanic', label: 'Механик бронзовых сфер', summary: 'Чинит шестерни и затворы.' },
        ],
      },
    ],
    stats: [
      { key: 'mind', name: 'Эрудиция', min: 1, max: 10, defaultValue: 5, description: 'Перевод и астрономия.' },
      { key: 'agility', name: 'Чуткость', min: 1, max: 10, defaultValue: 4, description: 'Обход ловушек и хрупких плит.' },
      { key: 'will', name: 'Сосредоточение', min: 1, max: 10, defaultValue: 4, description: 'Устойчивость к шёпоту залов.' },
      { key: 'presence', name: 'Авторитет', min: 1, max: 10, defaultValue: 3, description: 'Управление командой носильщиков.' },
    ],
    statPointsBudget: 4,
    skills: [
      { key: 'epigraphy', name: 'Эпиграфика', statKey: 'mind', description: 'Чтение древнего письма.' },
      { key: 'mechanisms', name: 'Механика', statKey: 'agility', description: 'Оценка замков и противовесов.' },
      { key: 'cartography', name: 'Картография', statKey: 'mind', description: 'Составление схем подземелья.' },
    ],
    skillPointsBudget: 5,
    equipmentOptions: {
      head: [{ id: 'sh1', name: 'Шёлковый платок от пыли', slot: 'head', description: 'Легко завязывается вокруг лица.' }],
      trinkets: [{ id: 'st1', name: 'Медная лупа на цепочке', slot: 'trinkets', description: 'Для мелких трещин на глине.' }],
      outer: [{ id: 'so1', name: 'Льняной халат экспедиции', slot: 'outer', description: 'Много карманов под скребки и мел.' }],
      torso: [{ id: 'str1', name: 'Лёгкая рубаха из светлой ткани', slot: 'torso', description: 'Комфортна в сухих залах.' }],
      hands: [{ id: 'sha1', name: 'Хлопковые перчатки архивариуса', slot: 'hands', description: 'Не оставляют жира на пергаменте.' }],
      under: [{ id: 'su1', name: 'Тонкое полотняное бельё', slot: 'under', description: 'Незаметное под одеждой.' }],
      legs: [{ id: 'sl1', name: 'Свободные штаны с ремнём', slot: 'legs', description: 'Подходят для подъёмов по лестницам.' }],
      feet: [{ id: 'sf1', name: 'Пыльные сандалии с закрытым носом', slot: 'feet', description: 'Тихие на каменном полу.' }],
      held: [{ id: 'she1', name: 'Складной фонарь и кисть', slot: 'held', description: 'Свет для верхних ярусов библиотеки.' }],
    },
    resources: [
      { key: 'water', name: 'Вода', unit: 'фл.', min: 0, max: 10, initial: 6, description: 'Чистая вода в кожаных бурдюках.' },
      { key: 'chalk', name: 'Заметки', unit: 'л.', min: 0, max: 30, initial: 12, description: 'Листы с копиями символов.' },
      { key: 'sanity', name: 'Спокойствие', unit: 'ед.', min: 0, max: 10, initial: 9, description: 'Стойкость к эху залов.' },
    ],
    techniques: [
      { id: 'stq1', name: 'Зеркальный угол', category: 'Наука', cost: '1 Заметка', description: 'Перенаправляет луч солнца на скрытый рельеф.' },
      { id: 'stq2', name: 'Слух по камню', category: 'Восприятие', cost: '0', description: 'Находит пустоты за несущей стеной.' },
    ],
    startingQuests: [
      { id: 'sq1', title: 'Недостающая линза', hook: 'В главном телескопе не хватает нижней призмы, а на пыльном полу видны свежие следы колёс.', difficulty: 'Средняя' },
    ],
  },
];
