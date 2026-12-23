import { DB } from '../db';
import { callProTalkBotApi } from '../protalk';
import { getSyncPgDB } from '../pg/cache/pgMemAdapter';
import { savePgDB } from '../db/postgres';
import {
  addCommentToPostInPg,
  fetchAllBlogPostsFromPg,
  fetchBlogPostBySlugOrIdFromPg
} from '../repos/blogPostsRepo';
import { normalizeProTalkMediaUrl } from '../../constants/proTalkStorage';

export type InferredGender = 'male' | 'female' | 'neutral';

export type PrCommentTone = 'pr_debate' | 'provocative' | 'mixed';

interface CandidateUser {
  id: string;
  firstName: string;
  lastName: string;
  displayName: string;
  username?: string;
  avatar?: string;
  gender: InferredGender;
}

interface GeneratedCommentDraft {
  userIndex: number;
  text: string;
  replyToIndex?: number | null;
}

const FEMALE_EXACT_NAMES = new Set([
  'анна', 'аня', 'мария', 'маша', 'елена', 'лена', 'ольга', 'оля', 'наталья', 'наталия',
  'наташа', 'ирина', 'ира', 'екатерина', 'катя', 'татьяна', 'таня', 'светлана', 'света',
  'юлия', 'юля', 'анастасия', 'настя', 'дарья', 'даша', 'виктория', 'вика', 'марина',
  'александра', 'полина', 'алина', 'кристина', 'ксюша', 'ксения', 'вероника', 'дианы',
  'диана', 'евгения', 'валерия', 'лера', 'софия', 'софья', 'соня', 'милана', 'ева',
  'кира', 'арины', 'арина', 'варвара', 'варя', 'ульяна', 'яны', 'яна', 'надежда', 'надя',
  'любовь', 'люба', 'людмила', 'люда', 'галина', 'галя', 'инна', 'оксана', 'снежана',
  'алла', 'элла', 'инга', 'зоя', 'вера', 'майя', 'тамара', 'лариса', 'жанна', 'регина',
  'эльвира', 'камилла', 'алиса', 'таисия', 'мирослава', 'дарина', 'диляра', 'гульнара',
  'айгуль', 'зарина', 'карина', 'маргарита', 'рита', 'лилия', 'лиля', 'олеся', 'аннамария',
  'виолетта', 'нелли', 'стелла', 'анжела', 'анжелика', 'юлиана', 'милена', 'элина',
  'anna', 'maria', 'elena', 'olga', 'natalia', 'irina', 'ekaterina', 'tatiana', 'svetlana',
  'julia', 'anastasia', 'daria', 'victoria', 'marina', 'polina', 'alina', 'kristina', 'ksenia'
]);

const MALE_EXACT_NAMES = new Set([
  'александр', 'саша', 'алексей', 'лёша', 'леша', 'дмитрий', 'дима', 'сергей', 'серёжа',
  'андрей', 'максим', 'макс', 'иван', 'ваня', 'михаил', 'миша', 'артём', 'артем', 'тёма',
  'никита', 'илья', 'кирилл', 'денис', 'егор', 'павел', 'паша', 'владимир', 'вова',
  'владислав', 'влад', 'роман', 'рома', 'евгений', 'олег', 'игорь', 'виктор', 'виталий',
  'константин', 'костя', 'антон', 'николай', 'коля', 'юрий', 'юра', 'степан', 'стёпа',
  'тимур', 'руслан', 'мара́т', 'марат', 'артур', 'даниил', 'данила', 'даня', 'семён', 'семен',
  'глеб', 'матвей', 'тимофей', 'фёдор', 'федор', 'ярослав', 'богдан', 'вадим', 'вячеслав',
  'слава', 'станислав', 'стас', 'георгий', 'гоша', 'григорий', 'гриша', 'борис', 'боря',
  'леонид', 'лёня', 'арсений', 'валентин', 'валерий', 'валера', 'геннадий', 'гена',
  'пётр', 'петр', 'петя', 'алекс', 'марк', 'лев', 'эдуард', 'эльдар', 'карен', 'давид',
  'рустам', 'рифат', 'альберт', 'рафаэль', 'демид', 'захар', 'назар', 'макар', 'платон',
  'alexander', 'alexey', 'dmitry', 'sergey', 'andrey', 'maxim', 'ivan', 'mikhail', 'artem',
  'nikita', 'ilya', 'kirill', 'denis', 'egor', 'pavel', 'vladimir', 'roman', 'oleg', 'igor',
  'victor', 'anton', 'nikolay', 'yuri', 'timur', 'ruslan', 'artur', 'daniil', 'mark'
]);

const AMBIGUOUS_NAMES = new Set([
  'саша', 'женя', 'валя', 'слава', 'шура', 'паша', 'витя', 'alex', 'sam', 'kim', 'max', 'dani'
]);

/**
 * Определяет пол пользователя по имени и фамилии.
 * Если имя неоднозначное, на латинице вне словаря или никнейм — возвращает 'neutral'.
 */
export function inferRussianGenderFromName(firstName?: string, lastName?: string): InferredGender {
  const f = String(firstName || '').trim().toLowerCase().replace(/[^a-zа-яё-]/gi, '');
  const l = String(lastName || '').trim().toLowerCase().replace(/[^a-zа-яё-]/gi, '');

  // Проверка по фамилии (часто точнее для двуполых имён типа Саша / Женя)
  if (l && /^[а-яё-]+$/.test(l) && l.length >= 4) {
    if (/(ова|ева|ёва|ина|ына|ская|цкая|ая|яя)$/.test(l)) return 'female';
    if (/(ов|ев|ёв|ин|ын|ский|цкий|ой|ий|ый)$/.test(l) && !/(ая|яя)$/.test(l)) {
      return 'male';
    }
  }

  if (!f || f.length < 2) return 'neutral';
  if (AMBIGUOUS_NAMES.has(f)) return 'neutral';
  if (FEMALE_EXACT_NAMES.has(f)) return 'female';
  if (MALE_EXACT_NAMES.has(f)) return 'male';

  // Эвристика только для однозначно кириллических полных имён
  if (/^[а-яё]+$/.test(f) && f.length >= 4) {
    if (/(ия|ья|на|ра|ла|та|да|га|за|ка|са|фа|ша|ща|ева|ина)$/.test(f)) {
      // Исключения мужских имён на -а/-я
      if (/^(никита|илья|кузьма|фома|савва|лука|данила|даня|стёпа|степа|дима|рома|ваня|миша|коля|петя|витя|вова|лёша|леша|юра|боря|гена|гоша|гриша|костя|толя|лёня|сева|федя)$/.test(f)) {
        return 'male';
      }
      return 'female';
    }
    if (/(ей|ий|й|р|н|м|л|с|т|д|в|г|к|п|б|з|х|ч|ш|щ)$/.test(f) && !/(гуль|эль|нель|любовь|асель)$/.test(f)) {
      return 'male';
    }
  }

  return 'neutral';
}

function getProTalkCreds() {
  const settings = DB.getSettings();
  const botId = settings?.protalkBotId?.trim() || process.env.PROTALK_BOT_ID || '66275';
  const botToken =
    settings?.protalkBotToken?.trim() ||
    process.env.PROTALK_BOT_TOKEN ||
    'GaycdyJeSzd3Jja0E2S9jVTQiekUVkrE';
  return { botId, botToken };
}

function shuffleArray<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function loadCandidateUsersFromPg(excludeUserId?: string): CandidateUser[] {
  const dbInstance = getSyncPgDB();
  if (!dbInstance) return [];

  const cleanExclude = String(excludeUserId || '').trim();
  const candidates: CandidateUser[] = [];

  try {
    const res = dbInstance.exec(
      `SELECT id, telegram_id, first_name, last_name, username, user_avatar, photo_url
       FROM users
       WHERE (first_name IS NOT NULL AND TRIM(first_name) != '')
          OR (username IS NOT NULL AND TRIM(username) != '')
       LIMIT 500`
    );
    if (!res[0]?.values) return [];

    for (const row of res[0].values) {
      const id = String(row[0] || '').trim();
      const tgId = row[1] ? String(row[1]).trim() : '';
      if (!id) continue;
      if (cleanExclude && (id === cleanExclude || tgId === cleanExclude)) continue;

      const firstName = String(row[2] || '').trim();
      const lastName = String(row[3] || '').trim();
      const username = String(row[4] || '').trim() || undefined;
      const avatar =
        normalizeProTalkMediaUrl(String(row[5] || '').trim()) ||
        normalizeProTalkMediaUrl(String(row[6] || '').trim()) ||
        undefined;

      const displayName = [firstName, lastName].filter(Boolean).join(' ').trim() || (username ? `@${username}` : '');
      if (!displayName || displayName.length < 2) continue;

      // Пропускаем технические/тестовые аккаунты
      const low = displayName.toLowerCase();
      if (low.includes('test_') || low.includes('guest_') || low === 'бот' || low === 'bot') continue;

      const gender = inferRussianGenderFromName(firstName, lastName);
      candidates.push({
        id,
        firstName,
        lastName,
        displayName,
        username,
        avatar,
        gender
      });
    }
  } catch (err) {
    console.warn('[AI PR Comments] Failed loading users from PG:', err);
  }

  return shuffleArray(candidates);
}

function stripHtmlAndMarkdown(raw: string): string {
  return String(raw || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]+\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[*_`~#>|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseJsonCommentsArray(raw: string): GeneratedCommentDraft[] {
  const text = String(raw || '').trim();
  if (!text) return [];

  const extractCandidates: string[] = [];
  const fencedMatch = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fencedMatch?.[1]) extractCandidates.push(fencedMatch[1].trim());
  const bracketStart = text.indexOf('[');
  const bracketEnd = text.lastIndexOf(']');
  if (bracketStart !== -1 && bracketEnd > bracketStart) {
    extractCandidates.push(text.slice(bracketStart, bracketEnd + 1));
  }
  const braceStart = text.indexOf('{');
  const braceEnd = text.lastIndexOf('}');
  if (braceStart !== -1 && braceEnd > braceStart) {
    extractCandidates.push(text.slice(braceStart, braceEnd + 1));
  }
  extractCandidates.push(text);

  for (const candidate of extractCandidates) {
    try {
      const parsed = JSON.parse(candidate);
      const list = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed?.comments)
        ? parsed.comments
        : [];
      if (list.length > 0) {
        return list
          .map((item: any) => {
            const uIdx = Number(item?.userIndex ?? item?.user_index ?? item?.idx ?? 0);
            const cText = String(item?.text ?? item?.comment ?? '').trim();
            const replyRaw = item?.replyToIndex ?? item?.reply_to_index ?? item?.replyTo ?? null;
            const replyToIndex =
              replyRaw !== null && replyRaw !== undefined && Number.isInteger(Number(replyRaw))
                ? Number(replyRaw)
                : null;
            return {
              userIndex: Number.isFinite(uIdx) ? uIdx : 0,
              text: cText,
              replyToIndex
            };
          })
          .filter((item: GeneratedCommentDraft) => item.text.length >= 4 && item.text.length <= 600);
      }
    } catch {
      // Try next candidate or salvage below
    }
  }

  // Fallback salvage: extract individual JSON objects if response was slightly truncated
  const salvaged: GeneratedCommentDraft[] = [];
  const objMatches = text.match(/\{[^{}]*"text"\s*:\s*"[^"]+"[^{}]*\}/g) || [];
  for (const objStr of objMatches) {
    try {
      const item = JSON.parse(objStr);
      const uIdx = Number(item?.userIndex ?? item?.user_index ?? 0);
      const cText = String(item?.text ?? '').trim();
      const replyRaw = item?.replyToIndex ?? item?.reply_to_index ?? null;
      if (cText.length >= 4) {
        salvaged.push({
          userIndex: Number.isFinite(uIdx) ? uIdx : 0,
          text: cText,
          replyToIndex:
            replyRaw !== null && replyRaw !== undefined && Number.isInteger(Number(replyRaw))
              ? Number(replyRaw)
              : null
        });
      }
    } catch {}
  }

  return salvaged;
}

function buildPrCommentsPrompt(params: {
  postTitle: string;
  postTextSnippet: string;
  usersChunk: CandidateUser[];
  batchCount: number;
  tone: PrCommentTone;
  existingCommentsSnippet: Array<{ index: number; author: string; text: string }>;
}): string {
  const { postTitle, postTextSnippet, usersChunk, batchCount, tone, existingCommentsSnippet } = params;

  const userLines = usersChunk.map((u, idx) => {
    const gLabel =
      u.gender === 'male'
        ? 'мужской пол'
        : u.gender === 'female'
        ? 'женский пол'
        : 'пол неясен — пиши строго обезличенно без рода';
    return `${idx}: ${u.displayName} (${gLabel})`;
  });

  const existingBlock =
    existingCommentsSnippet.length > 0
      ? `\nУже написанные комментарии в ветке (можно отвечать на них по глобальному индексу? Нет, отвечай только через replyToIndex внутри ТЕКУЩЕГО списка 0..${batchCount - 1}, но учитывай контекст):\n${existingCommentsSnippet
          .slice(-6)
          .map((c) => `- ${c.author}: ${c.text.slice(0, 120)}`)
          .join('\n')}\n`
      : '';

  const toneInstruction =
    tone === 'provocative'
      ? 'Усиль градус полемики: больше острых сомнений, неудобных вопросов, иронии, споров о цифрах и мотивации, критики PR-подачи и жёсткой реакции скептиков vs защитников.'
      : tone === 'mixed'
      ? 'Смешай резких критиков, ироничных скептиков, прагматиков, защитников позиции автора и людей с вопросами по существу.'
      : 'Сделай живую PR-дискуссию для анализа реакции аудитории: спорные тезисы, провокационные вопросы, скепсис, попытки поддеть идею, контраргументы и короткие ответы тех, кто заступается или спорит в ответ.';

  return `Ты моделируешь живую ветку комментариев в соцсети под постом для анализа PR-реакции аудитории.
Нужно сгенерировать ровно ${batchCount} коротких, ёмких, максимально похожих на реальную человеческую речь комментариев и ответов на комментарии от имени реальных пользователей из списка ниже.

Заголовок поста: ${postTitle}
Текст поста (фрагмент):
${postTextSnippet}
${existingBlock}
Список пользователей (используй поле userIndex от 0 до ${usersChunk.length - 1}, старайся чередовать разных людей):
${userLines.join('\n')}

Характер ветки:
${toneInstruction}

Жёсткие правила стиля и реализма:
1. Каждый комментарий короткий и живой (от 4 до 28 слов), без канцелярита, без рекламного восторга и без ИИ-штампов («Отличный пост!», «Полностью согласен, интересная тема!», «Спасибо за статью!» — запрещено).
2. Создай острый конфликт мнений и здоровую провокацию вокруг темы поста: скепсис, недоверие, едкие замечания по делу, вопросы «а кто за это заплатит?», «пахнет прогревом», «опять приукрасили», и контраргументы тех, кто отвечает в ветке.
3. Около 35–45% записей делай ответами на предыдущие комментарии из этого же массива: укажи "replyToIndex" равным индексу (0..${batchCount - 1}, строго меньше текущего индекса элемента), для корневых комментариев ставь "replyToIndex": null.
4. СТРОГО соблюдай пол каждого пользователя:
   - Если указано «мужской пол» — допустимы формы «я проверил», «согласен», «сам видел».
   - Если указано «женский пол» — допустимы формы «я проверила», «согласна», «сама видела».
   - Если указано «пол неясен — пиши строго обезличенно без рода» — КАТЕГОРИЧЕСКИ ЗАПРЕЩЕНЫ глаголы и краткие прилагательные в роде («был/была», «видел/видела», «думал/думала», «уверен/уверена», «согласен/согласна», «рад/рада», «сам/сама»). Пиши безлично или в настоящем/будущем времени («Звучит спорно», «Похоже на прогрев», «А цифры где?», «С этим трудно согласиться», «Мне кажется, тут перегнули»).
5. Разнообразие пунктуации и интонаций: где-то вопрос, где-то короткая реплика со строчной, где-то многоточие, редкие уместные эмодзи (не в каждом комменте).
6. Безопасность: провоцируй и спорь жёстко вокруг ИДЕЙ, поступков, цифр и PR-позиции, но без мата, расизма, угроз, травли конкретных людей и призывов к насилию.

Верни ответ СТРОГО в формате JSON-массива без пояснений до или после:
[
  {"userIndex": 0, "text": "Звучит красиво, но где реальные цифры? Пока похоже на обычный прогрев.", "replyToIndex": null},
  {"userIndex": 1, "text": "Да ладно, нормальная позиция, просто неудобная для многих.", "replyToIndex": 0}
]`;
}

export async function generateAiPrCommentsForPost(params: {
  postIdOrSlug: string;
  count?: number;
  tone?: PrCommentTone;
  requestedByUserId?: string;
}): Promise<{
  success: boolean;
  postId?: string;
  generatedCount: number;
  comments: any[];
  error?: string;
}> {
  const cleanPostKey = String(params.postIdOrSlug || '').trim();
  if (!cleanPostKey) {
    return { success: false, generatedCount: 0, comments: [], error: 'Не указан идентификатор поста' };
  }

  const post = fetchBlogPostBySlugOrIdFromPg(cleanPostKey);
  if (!post) {
    return { success: false, generatedCount: 0, comments: [], error: 'Публикация не найдена' };
  }

  const targetCount = Math.min(50, Math.max(10, Math.round(Number(params.count) || 16)));
  const tone: PrCommentTone =
    params.tone === 'provocative' || params.tone === 'mixed' ? params.tone : 'pr_debate';

  const postAuthorId = String(post.userId || post.authorUserId || post.author?.id || '').trim();
  const candidates = loadCandidateUsersFromPg(postAuthorId);

  if (candidates.length === 0) {
    return {
      success: false,
      postId: post.id,
      generatedCount: 0,
      comments: [],
      error: 'В базе данных не найдено подходящих пользователей для генерации комментариев'
    };
  }

  const postTitle = stripHtmlAndMarkdown(post.title || 'Публикация').slice(0, 220);
  const postTextSnippet = stripHtmlAndMarkdown(post.content || post.postText || post.desc || '').slice(0, 2200);
  const { botId, botToken } = getProTalkCreds();
  const callerUserId = String(params.requestedByUserId || postAuthorId || 'admin');

  const insertedComments: any[] = [];
  const existingSnippet: Array<{ index: number; author: string; text: string }> = [];

  // Бьём на батчи до 18 комментариев за один вызов, чтобы JSON не обрезался
  let remaining = targetCount;
  let userCursor = 0;
  const maxBatchSize = 18;
  const baseTimeMs = Date.now() - Math.min(targetCount * 6, 180) * 60 * 1000;

  while (remaining > 0) {
    const batchCount = Math.min(remaining, maxBatchSize);
    const usersChunk: CandidateUser[] = [];
    for (let i = 0; i < Math.min(candidates.length, Math.max(batchCount, 12)); i++) {
      usersChunk.push(candidates[(userCursor + i) % candidates.length]);
    }
    userCursor = (userCursor + batchCount) % candidates.length;

    const prompt = buildPrCommentsPrompt({
      postTitle,
      postTextSnippet,
      usersChunk,
      batchCount,
      tone,
      existingCommentsSnippet: existingSnippet
    });

    let rawReply = '';
    try {
      rawReply = await callProTalkBotApi(prompt, botId, botToken, callerUserId);
    } catch (err: any) {
      console.error('[AI PR Comments] ProTalk API error:', err?.message || err);
      if (insertedComments.length > 0) break;
      return {
        success: false,
        postId: post.id,
        generatedCount: 0,
        comments: [],
        error: `Ошибка обращения к нейросети: ${err?.message || 'не удалось получить ответ'}`
      };
    }

    const drafts = parseJsonCommentsArray(rawReply);
    if (drafts.length === 0) {
      console.warn('[AI PR Comments] Empty/unparseable JSON reply for batch:', rawReply.slice(0, 260));
      if (insertedComments.length > 0) break;
      return {
        success: false,
        postId: post.id,
        generatedCount: 0,
        comments: [],
        error: 'Нейросеть вернула некорректный формат комментариев'
      };
    }

    const batchIds: string[] = [];
    const batchToInsert = drafts.slice(0, batchCount);

    for (let i = 0; i < batchToInsert.length; i++) {
      const draft = batchToInsert[i];
      const safeUserIdx =
        Number.isInteger(draft.userIndex) && draft.userIndex >= 0 && draft.userIndex < usersChunk.length
          ? draft.userIndex
          : i % usersChunk.length;
      const author = usersChunk[safeUserIdx];

      let parentCommentId: string | null = null;
      if (
        draft.replyToIndex !== null &&
        draft.replyToIndex !== undefined &&
        draft.replyToIndex >= 0 &&
        draft.replyToIndex < i &&
        batchIds[draft.replyToIndex]
      ) {
        parentCommentId = batchIds[draft.replyToIndex];
      }

      const globalPos = insertedComments.length;
      const stepOffsetMs = (globalPos + 1) * (2.5 + Math.random() * 4.5) * 60 * 1000;
      const createdAtIso = new Date(Math.min(Date.now() - 15000, baseTimeMs + stepOffsetMs)).toISOString();

      const randomLikes = 1 + Math.floor(Math.random() * 5);
      const created = addCommentToPostInPg({
        postId: post.id,
        parentCommentId,
        authorName: author.displayName,
        authorAvatar: author.avatar,
        authorUserId: author.id,
        authorUsername: author.username,
        text: draft.text,
        likesCount: randomLikes,
        createdAt: createdAtIso,
        skipNotifications: true,
        skipSave: true
      });

      if (created?.id) {
        batchIds.push(created.id);
        insertedComments.push(created);
        existingSnippet.push({
          index: globalPos,
          author: author.displayName,
          text: draft.text
        });
      } else {
        batchIds.push('');
      }
    }

    remaining -= batchToInsert.length;
    if (batchToInsert.length === 0) break;
  }

  savePgDB();

  console.log(
    `[AI PR Comments] Generated ${insertedComments.length} comments (target=${targetCount}, tone=${tone}) for post "${post.id}"`
  );

  return {
    success: insertedComments.length > 0,
    postId: post.id,
    generatedCount: insertedComments.length,
    comments: insertedComments
  };
}

// Track active auto-generations in memory to avoid duplicate parallel runs on the same post
const activeAutoCommentPosts = new Set<string>();

/**
 * Запускает фоновую авто-генерацию PR-комментариев при создании/синхронизации нового поста.
 */
export function scheduleAutoAiPrCommentsForPost(params: {
  postIdOrSlug: string;
  count?: number;
  tone?: PrCommentTone;
  requestedByUserId?: string;
}): void {
  const key = String(params.postIdOrSlug || '').trim();
  if (!key || activeAutoCommentPosts.has(key)) return;

  // Небольшой случайный диапазон 12..24 при авто-генерации, если явно не передано
  const resolvedCount =
    params.count !== undefined
      ? Math.min(50, Math.max(10, Math.round(Number(params.count) || 15)))
      : 12 + Math.floor(Math.random() * 13);

  activeAutoCommentPosts.add(key);
  setTimeout(() => {
    void generateAiPrCommentsForPost({
      postIdOrSlug: key,
      count: resolvedCount,
      tone: params.tone || 'pr_debate',
      requestedByUserId: params.requestedByUserId
    })
      .catch((err) => {
        console.warn(`[AI PR Comments] Background generation failed for ${key}:`, err?.message || err);
      })
      .finally(() => {
        activeAutoCommentPosts.delete(key);
      });
  }, 1200);
}

/**
 * Пакетная генерация комментариев для текущих постов в ленте блога (у кого меньше minComments).
 */
export async function generateAiPrCommentsBatch(params?: {
  limitPosts?: number;
  countPerPost?: number;
  minExistingComments?: number;
  concurrency?: number;
  tone?: PrCommentTone;
  requestedByUserId?: string;
}): Promise<{
  success: boolean;
  processedPosts: number;
  totalCommentsCreated: number;
  results: Array<{ postId: string; title: string; generatedCount: number; error?: string }>;
}> {
  const dbInstance = getSyncPgDB();
  if (!dbInstance) {
    return { success: false, processedPosts: 0, totalCommentsCreated: 0, results: [] };
  }

  const limitPosts = Math.min(250, Math.max(1, Number(params?.limitPosts) || 10));
  const countPerPost = Math.min(50, Math.max(10, Number(params?.countPerPost) || 12));
  const minExisting = Math.max(0, Number(params?.minExistingComments ?? 10));
  const concurrency = Math.min(8, Math.max(1, Number(params?.concurrency) || 4));

  const allPosts = fetchAllBlogPostsFromPg({ sort: 'date', sortDir: 'desc' });
  const targetPosts: Array<{ id: string; title: string }> = allPosts
    .filter((p) => Number(p.commentsCount || 0) < minExisting)
    .slice(0, limitPosts)
    .map((p) => ({ id: String(p.id), title: String(p.title || '') }));

  const results: Array<{ postId: string; title: string; generatedCount: number; error?: string }> = [];
  let totalCommentsCreated = 0;

  let cursor = 0;
  const worker = async () => {
    while (cursor < targetPosts.length) {
      const idx = cursor++;
      const p = targetPosts[idx];
      if (!p) break;
      const out = await generateAiPrCommentsForPost({
        postIdOrSlug: p.id,
        count: countPerPost,
        tone: params?.tone || 'pr_debate',
        requestedByUserId: params?.requestedByUserId
      });
      results.push({
        postId: p.id,
        title: p.title,
        generatedCount: out.generatedCount,
        error: out.error
      });
      totalCommentsCreated += out.generatedCount;
    }
  };

  await Promise.all(Array.from({ length: Math.min(concurrency, targetPosts.length) }, () => worker()));

  return {
    success: true,
    processedPosts: targetPosts.length,
    totalCommentsCreated,
    results
  };
}

let activeBatchStatus: {
  running: boolean;
  startedAt: string | null;
  finishedAt: string | null;
  totalTargetPosts: number;
  processedPosts: number;
  succeededPosts: number;
  failedPosts: number;
  totalCommentsCreated: number;
  lastPostId: string | null;
  lastError: string | null;
} = {
  running: false,
  startedAt: null,
  finishedAt: null,
  totalTargetPosts: 0,
  processedPosts: 0,
  succeededPosts: 0,
  failedPosts: 0,
  totalCommentsCreated: 0,
  lastPostId: null,
  lastError: null
};

export function getAiPrCommentsBatchStatus() {
  return { ...activeBatchStatus };
}

export function startAiPrCommentsBatchJob(params?: {
  limitPosts?: number;
  countPerPost?: number;
  minExistingComments?: number;
  concurrency?: number;
  tone?: PrCommentTone;
  requestedByUserId?: string;
}) {
  if (activeBatchStatus.running) {
    return { started: false, status: getAiPrCommentsBatchStatus() };
  }

  const limitPosts = Math.min(300, Math.max(1, Number(params?.limitPosts) || 200));
  const minExisting = Math.max(0, Number(params?.minExistingComments ?? 10));
  const concurrency = Math.min(8, Math.max(1, Number(params?.concurrency) || 5));
  const allPosts = fetchAllBlogPostsFromPg({ sort: 'date', sortDir: 'desc' });
  const targetPosts = allPosts
    .filter((p) => Number(p.commentsCount || 0) < minExisting)
    .slice(0, limitPosts)
    .map((p) => ({ id: String(p.id), title: String(p.title || '') }));

  activeBatchStatus = {
    running: targetPosts.length > 0,
    startedAt: new Date().toISOString(),
    finishedAt: targetPosts.length === 0 ? new Date().toISOString() : null,
    totalTargetPosts: targetPosts.length,
    processedPosts: 0,
    succeededPosts: 0,
    failedPosts: 0,
    totalCommentsCreated: 0,
    lastPostId: null,
    lastError: null
  };

  if (targetPosts.length > 0) {
    setTimeout(async () => {
      let cursor = 0;
      const worker = async () => {
        while (cursor < targetPosts.length) {
          const idx = cursor++;
          const p = targetPosts[idx];
          if (!p) break;
          // Random count between 10 and 18 if countPerPost not explicitly fixed
          const resolvedCount = params?.countPerPost
            ? Math.min(50, Math.max(10, Math.round(Number(params.countPerPost))))
            : 10 + Math.floor(Math.random() * 9);
          try {
            const out = await generateAiPrCommentsForPost({
              postIdOrSlug: p.id,
              count: resolvedCount,
              tone: params?.tone || 'pr_debate',
              requestedByUserId: params?.requestedByUserId
            });
            activeBatchStatus.processedPosts += 1;
            activeBatchStatus.lastPostId = p.id;
            if (out.success && out.generatedCount > 0) {
              activeBatchStatus.succeededPosts += 1;
              activeBatchStatus.totalCommentsCreated += out.generatedCount;
            } else {
              activeBatchStatus.failedPosts += 1;
              activeBatchStatus.lastError = out.error || 'empty';
            }
          } catch (err: any) {
            activeBatchStatus.processedPosts += 1;
            activeBatchStatus.failedPosts += 1;
            activeBatchStatus.lastPostId = p.id;
            activeBatchStatus.lastError = err?.message || String(err);
          }
        }
      };

      try {
        await Promise.all(
          Array.from({ length: Math.min(concurrency, targetPosts.length) }, () => worker())
        );
      } finally {
        activeBatchStatus.running = false;
        activeBatchStatus.finishedAt = new Date().toISOString();
        console.log('[AI PR Comments Batch Job] Finished:', activeBatchStatus);
      }
    }, 100);
  }

  return { started: true, status: getAiPrCommentsBatchStatus() };
}
