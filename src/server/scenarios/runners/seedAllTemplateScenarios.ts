import { PgCloudDatabase, getPgDB, savePgDB } from '../../db/postgres';
import {
  getAllSceneriesFromDb,
  getDeletedScenarioIdsFromDb,
  getScenarioByIdFromDb,
  upsertScenarioInDb
} from '../../db/sceneriesTable';
import { listTemplatesFromDb } from '../../templates/templatesRepo';
import { HUMAN_POST_STYLES, HUMAN_RICH_POST_STYLES, type GenerationTemplateItem } from '../../../shared/humanPrompts/postAndStructureTemplates';
import {
  MUSE_818_ROBOT_RECRUITER_TEMPLATE_ID,
  RESTREAMSAV_CHANNEL_HANDLE,
  RESTREAMSAV_SCENARIO_ID,
  buildScenarioWorkflowFromDbTemplate
} from '../../../shared/museRobotCarouselWorkflow';
import { computeScenarioNextRunFromTrigger } from '../scenarioScheduleCalc';
import { executeScenarioTestAndPersist } from './scenarioTesting';
import { pgQuery } from '../../pg/client/pgHttpClient';
import { interpolatePgParams } from '../../pg/cache/pgHydrator';
import {
  normalizeParserChannelTarget,
  verifyParserBotInChannel
} from '../../crosspost/parserChannelGuard';

const TEMPLATE_EXAMPLES_SEED_KEY = 'template_examples_restreamsav_v1';

export interface TemplateBatchRunStatus {
  running: boolean;
  startedAt?: string;
  finishedAt?: string;
  total: number;
  processed: number;
  succeeded: number;
  failed: number;
  currentTemplateId?: string;
  results: Array<{
    templateId: string;
    scenarioId: string;
    status: 'ok' | 'skipped' | 'error';
    message?: string;
  }>;
}

const batchStatus: TemplateBatchRunStatus = {
  running: false,
  total: 0,
  processed: 0,
  succeeded: 0,
  failed: 0,
  results: []
};

export function getTemplateExamplesBatchStatus(): TemplateBatchRunStatus {
  return {
    ...batchStatus,
    results: [...batchStatus.results]
  };
}

function normalizeHandle(raw: unknown): string {
  return String(raw || '')
    .trim()
    .replace(/^https?:\/\/t\.me\//i, '')
    .replace(/^@+/, '')
    .toLowerCase();
}

export function findRestreamsavChannelOwner(db: PgCloudDatabase): {
  ownerUserId: string;
  resolvedHandle: string;
} | null {
  try {
    const channelRows = db.exec(
      `SELECT id, user_id, username, name, telegram_id FROM channels`
    );
    const cols = channelRows[0]?.columns || [];
    const values = channelRows[0]?.values || [];

    for (const row of values) {
      const obj: Record<string, any> = {};
      cols.forEach((c, idx) => {
        obj[c] = row[idx];
      });
      const candUser = normalizeHandle(obj.username);
      const candId = normalizeHandle(obj.id);
      const candTgId = normalizeHandle(obj.telegram_id);
      const candName = normalizeHandle(obj.name);

      if (
        candUser === 'restreamsav' ||
        candId === 'restreamsav' ||
        candTgId === 'restreamsav' ||
        candName === 'restreamsav'
      ) {
        const ownerUserId = String(obj.user_id || '').trim();
        const resolvedHandle = obj.username
          ? obj.username.startsWith('@')
            ? obj.username
            : `@${obj.username}`
          : RESTREAMSAV_CHANNEL_HANDLE;
        if (ownerUserId) {
          return { ownerUserId, resolvedHandle };
        }
      }
    }
  } catch {}
  return null;
}

function scenarioLinksTemplate(scen: any, templateId: string): boolean {
  if (!scen) return false;
  if (templateId === MUSE_818_ROBOT_RECRUITER_TEMPLATE_ID && scen.id === RESTREAMSAV_SCENARIO_ID) {
    return true;
  }
  if (scen.id === `scen_tpl_${templateId}_restreamsav`) {
    return true;
  }
  if (String(scen.templateId || '') === templateId) {
    return true;
  }
  const nodes = Array.isArray(scen.nodes) ? scen.nodes : [];
  return nodes.some((n: any) => String(n?.config?.scenarioId || '') === templateId);
}

function buildScenarioForTemplate(
  tpl: GenerationTemplateItem,
  ownerUserId: string,
  resolvedHandle: string
) {
  const cfg = (tpl.configJson && typeof tpl.configJson === 'object' ? tpl.configJson : {}) as Record<string, any>;
  const styleId = String(cfg.postStyleId || '').trim();
  const matchedStyle =
    styleId && styleId !== 'none'
      ? HUMAN_POST_STYLES.find((s) => s.id === styleId) ||
        HUMAN_RICH_POST_STYLES.find((s) => s.id === styleId) ||
        null
      : null;

  const built = buildScenarioWorkflowFromDbTemplate({
    name: `${tpl.title} (${resolvedHandle})`,
    category: String(cfg.topicAngle || tpl.description || 'Личный опыт и наблюдения'),
    targetChannels: [resolvedHandle],
    format: tpl.category === 'scenario_rich' || cfg.format === 'rich' ? 'rich' : 'v2',
    templateId: tpl.id,
    dbTemplate: tpl,
    matchedStyle: matchedStyle
      ? { id: matchedStyle.id, title: matchedStyle.title, prompt: matchedStyle.prompt }
      : null
  });

  const scenarioId =
    tpl.id === MUSE_818_ROBOT_RECRUITER_TEMPLATE_ID
      ? RESTREAMSAV_SCENARIO_ID
      : `scen_tpl_${tpl.id}_restreamsav`;

  const scenarioObj = {
    id: scenarioId,
    userId: ownerUserId,
    templateId: tpl.id,
    name: built.name,
    description: built.description,
    category: String(cfg.topicAngle || 'Практика и опыт'),
    topicCategory: String(cfg.topicAngle || 'Практика и опыт'),
    enabled: tpl.id === MUSE_818_ROBOT_RECRUITER_TEMPLATE_ID,
    schedule: built.schedule,
    targetChannels: [resolvedHandle],
    messageFormat: built.messageFormat,
    steps: [],
    nodes: built.nodes,
    edges: built.edges,
    testResults: {},
    workflowLayout: 'canvas',
    createdAt: new Date().toISOString()
  };

  const calc = computeScenarioNextRunFromTrigger(scenarioObj, new Date());
  return {
    ...scenarioObj,
    schedule: calc.humanSchedule || built.schedule,
    nextRunAt: calc.nextRunIso || null
  };
}

export async function ensureAndRunAllTemplateScenariosForRestreamsav(opts?: {
  runMissingTests?: boolean;
  forceRerunAll?: boolean;
  targetTemplateId?: string;
  skipIfSeedMarkerPresent?: boolean;
  skipBillingCharge?: boolean;
}): Promise<TemplateBatchRunStatus> {
  if (batchStatus.running) {
    return getTemplateExamplesBatchStatus();
  }

  const db = await getPgDB();
  const owner = findRestreamsavChannelOwner(db);
  if (!owner) {
    return {
      running: false,
      total: 0,
      processed: 0,
      succeeded: 0,
      failed: 0,
      results: []
    };
  }

  if (opts?.skipIfSeedMarkerPresent) {
    try {
      const markerRows = db.exec(
        `SELECT setting_value FROM app_settings WHERE setting_key = ? LIMIT 1`,
        [TEMPLATE_EXAMPLES_SEED_KEY]
      );
      if (markerRows[0]?.values?.length) {
        return getTemplateExamplesBatchStatus();
      }
    } catch {}
  }

  const [v2Tpls, richTpls] = await Promise.all([
    listTemplatesFromDb({ category: 'scenario_v2' }),
    listTemplatesFromDb({ category: 'scenario_rich' })
  ]);
  const allTemplates = [...v2Tpls, ...richTpls].filter((t) =>
    opts?.targetTemplateId ? t.id === opts.targetTemplateId : true
  );

  const existingScenarios = getAllSceneriesFromDb(db);
  const scenariosForChannel = existingScenarios.filter((s: any) => {
    const chs = Array.isArray(s.targetChannels) ? s.targetChannels : [];
    const targetsRestream = chs.some((c: string) => normalizeHandle(c) === 'restreamsav');
    return targetsRestream || s.id === RESTREAMSAV_SCENARIO_ID || String(s.id || '').endsWith('_restreamsav');
  });

  const deletedIds = getDeletedScenarioIdsFromDb(db);
  const scenarioByTplId = new Map<string, any>();
  for (const tpl of allTemplates) {
    const expectedScenarioId =
      tpl.id === MUSE_818_ROBOT_RECRUITER_TEMPLATE_ID
        ? RESTREAMSAV_SCENARIO_ID
        : `scen_tpl_${tpl.id}_restreamsav`;

    let matched =
      scenariosForChannel.find((s: any) => scenarioLinksTemplate(s, tpl.id)) ||
      (tpl.id === MUSE_818_ROBOT_RECRUITER_TEMPLATE_ID
        ? getScenarioByIdFromDb(db, RESTREAMSAV_SCENARIO_ID)
        : null);

    if (!matched && !deletedIds.has(expectedScenarioId) && !deletedIds.has(tpl.id)) {
      const builtScen = buildScenarioForTemplate(tpl, owner.ownerUserId, owner.resolvedHandle);
      upsertScenarioInDb(db, builtScen);
      matched = builtScen;
    }
    if (matched) {
      scenarioByTplId.set(tpl.id, matched);
    }
  }
  savePgDB();

  const shouldRunTests = Boolean(opts?.runMissingTests || opts?.forceRerunAll);
  if (!shouldRunTests) {
    if (!opts?.targetTemplateId && allTemplates.length > 0) {
      const nowIso = new Date().toISOString();
      const markerSql = `INSERT INTO app_settings (setting_key, setting_value, updated_at)
        VALUES ($1, $2, $3)
        ON CONFLICT (setting_key) DO UPDATE SET setting_value = EXCLUDED.setting_value, updated_at = EXCLUDED.updated_at`;
      try {
        db.mem?.public?.none(interpolatePgParams(markerSql, [TEMPLATE_EXAMPLES_SEED_KEY, '1', nowIso]));
      } catch {}
      await pgQuery(markerSql, [TEMPLATE_EXAMPLES_SEED_KEY, '1', nowIso]).catch(() => null);
      savePgDB();
    }
    return {
      running: false,
      total: allTemplates.length,
      processed: allTemplates.length,
      succeeded: allTemplates.length,
      failed: 0,
      results: allTemplates.map((t) => ({
        templateId: t.id,
        scenarioId: scenarioByTplId.get(t.id)?.id || '',
        status: 'skipped',
        message: 'Сценарий проверен в БД'
      }))
    };
  }

  const targetsToRun = allTemplates.filter(
    (t) => opts?.forceRerunAll || !t.configJson?.lastExampleMeta?.isLastSentPost
  );

  batchStatus.running = true;
  batchStatus.startedAt = new Date().toISOString();
  batchStatus.finishedAt = undefined;
  batchStatus.total = targetsToRun.length;
  batchStatus.processed = 0;
  batchStatus.succeeded = 0;
  batchStatus.failed = 0;
  batchStatus.currentTemplateId = undefined;
  batchStatus.results = [];

  try {
    for (const tpl of targetsToRun) {
      batchStatus.currentTemplateId = tpl.id;
      const scen = scenarioByTplId.get(tpl.id);
      const nodes = Array.isArray(scen?.nodes) ? scen.nodes : [];
      const publishNode =
        nodes.find((n: any) => n.type === 'publish_post' && n.enabled !== false) ||
        nodes[nodes.length - 1];

      if (!scen || !publishNode) {
        batchStatus.processed++;
        batchStatus.failed++;
        batchStatus.results.push({
          templateId: tpl.id,
          scenarioId: scen?.id || '',
          status: 'error',
          message: 'Блок публикации не найден'
        });
        continue;
      }

      const webhookNode = nodes.find(
        (n: any) => n && n.enabled !== false && n.type === 'trigger_telegram_webhook'
      );
      let webhookTestCtx: Record<string, any> | undefined;
      if (webhookNode) {
        const rawSrc =
          (Array.isArray(webhookNode.config?.sourceParserChannels) && webhookNode.config.sourceParserChannels[0]) ||
          String(webhookNode.config?.sourceParserChannel || '').trim();
        const normSrc = normalizeParserChannelTarget(String(rawSrc || '').trim());
        const verif = normSrc.valid
          ? await verifyParserBotInChannel(normSrc.chatTarget, { forceRefresh: true }).catch(() => null)
          : null;
        if (!normSrc.valid || !verif?.isAdmin) {
          batchStatus.processed++;
          batchStatus.results.push({
            templateId: tpl.id,
            scenarioId: scen.id,
            status: 'skipped',
            message:
              verif?.reason ||
              normSrc.reason ||
              'Пропущено: не указан канал-источник или @iismmAI не добавлен администратором в канал'
          });
          continue;
        }
        webhookTestCtx = {
          webhookVerified: true,
          parsedPostText:
            `Тестовый материал для шаблона «${tpl.title}»: как автоматизировать редакцию канала без потери авторского голоса.`,
          text:
            `Тестовый материал для шаблона «${tpl.title}»: как автоматизировать редакцию канала без потери авторского голоса.`,
          topic: tpl.title,
          sourceChannel: verif.chatUsername || normSrc.chatTarget
        };
      }

      try {
        const res = await executeScenarioTestAndPersist({
          scenarioId: scen.id,
          scenarioSnapshot: scen,
          targetNodeId: publishNode.id,
          testMode: 'chain',
          allowLivePublish: true,
          skipBillingCharge: Boolean(opts?.skipBillingCharge),
          userId: owner.ownerUserId,
          context: {
            styleMeta: {
              scenarioTemplateId: tpl.id
            },
            ...(webhookTestCtx || {})
          }
        });
        batchStatus.processed++;
        if (res.success) {
          batchStatus.succeeded++;
          batchStatus.results.push({
            templateId: tpl.id,
            scenarioId: scen.id,
            status: 'ok',
            message: res.message
          });
        } else {
          batchStatus.failed++;
          batchStatus.results.push({
            templateId: tpl.id,
            scenarioId: scen.id,
            status: 'error',
            message: res.deliveryError || res.message
          });
        }
      } catch (err: any) {
        batchStatus.processed++;
        batchStatus.failed++;
        batchStatus.results.push({
          templateId: tpl.id,
          scenarioId: scen.id,
          status: 'error',
          message: err?.message || 'Ошибка тестового запуска'
        });
      }
    }

    if (batchStatus.failed === 0 && targetsToRun.length > 0) {
      const nowIso = new Date().toISOString();
      const sql = `INSERT INTO app_settings (setting_key, setting_value, updated_at)
        VALUES ($1, $2, $3)
        ON CONFLICT (setting_key) DO UPDATE SET setting_value = EXCLUDED.setting_value, updated_at = EXCLUDED.updated_at`;
      try {
        db.mem?.public?.none(interpolatePgParams(sql, [TEMPLATE_EXAMPLES_SEED_KEY, '1', nowIso]));
      } catch {}
      await pgQuery(sql, [TEMPLATE_EXAMPLES_SEED_KEY, '1', nowIso]).catch(() => null);
      savePgDB();
    }
  } finally {
    batchStatus.running = false;
    batchStatus.currentTemplateId = undefined;
    batchStatus.finishedAt = new Date().toISOString();
  }

  return getTemplateExamplesBatchStatus();
}
