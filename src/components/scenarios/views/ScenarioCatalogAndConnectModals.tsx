import React, { useEffect, useState } from 'react';
import { Plus, Bot, ArrowDown } from 'lucide-react';
import { WorkflowNode } from '../../../types';
import { ScenarioImageCosts } from '../ScenarioImageNodeConfig';
import {
  NODE_DEFINITIONS,
  NodeTypeDefinition,
  resolveNodeDef,
  getDynamicNodeCost
} from '../scenarioDefinitions';
import { GradientSelect } from '../../ui-kit/GradientDropdown';
import { UnboxedMetaLine } from '../../ui-kit/ResponsiveActionBtn';
import { usePricingConfig } from '../../../hooks/usePricingConfig';
import { formatIirkyCount } from '../../../shared/pricingConfig';
import { ScenarioModalShell } from './ScenarioModals';

const CATALOG_CATEGORIES = [
  { value: 'all', label: 'Все блоки формата' },
  { value: 'trigger', label: 'Триггеры' },
  { value: 'ai', label: 'Нейрогенерация' },
  { value: 'format', label: 'Части и оформление' },
  { value: 'logic', label: 'Условия и паузы' },
  { value: 'delivery', label: 'Публикация и черновик' }
];

export const ScenarioCatalogModal: React.FC<{
  isOpen: boolean;
  scenarioFormat: 'v2' | 'rich';
  isV2Album?: boolean;
  costs?: ScenarioImageCosts;
  onClose: () => void;
  onAddNode: (def: NodeTypeDefinition) => void;
}> = ({ isOpen, scenarioFormat, isV2Album = false, costs, onClose, onAddNode }) => {
  const [activeCategory, setActiveCategory] = useState<string>('all');
  const { pricing } = usePricingConfig();
  const effectiveCosts: ScenarioImageCosts = costs || {
    cost829: pricing.imageModels.func_829,
    cost787: pricing.imageModels.func_787,
    cost621: pricing.imageModels.func_621,
    cost826: pricing.imageModels.func_826,
    cost818: pricing.imageModels.func_818,
    cost791: pricing.imageModels.func_791,
    pricingConfig: pricing
  };

  if (!isOpen) return null;

  const visibleDefs = NODE_DEFINITIONS.filter((def) => {
    if (def.isLegacyHidden) return false;
    if (isV2Album && def.type === 'format_inline_buttons') return false;
    const matchesFormat =
      !def.supportedFormats || def.supportedFormats.includes(scenarioFormat);
    if (!matchesFormat) return false;
    if (activeCategory !== 'all' && def.category !== activeCategory) return false;
    return true;
  });

  return (
    <ScenarioModalShell
      title={`Каталог блоков конструктора ${scenarioFormat === 'rich' ? 'Rich' : 'v2'}`}
      subtitle={
        scenarioFormat === 'rich'
          ? 'Блоки смыслового деления на части (1–10), визуала частей и сборки Rich-поста'
          : 'Блоки разметки v2, 7 типов медиа-вложений, промптов и публикации'
      }
      icon={<Plus size={18} />}
      onClose={onClose}
    >
      <GradientSelect
        label="Категория блоков"
        value={activeCategory}
        options={CATALOG_CATEGORIES}
        onChange={setActiveCategory}
      />

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {visibleDefs.map((def) => {
          const IconComp = def.icon;
          const isExclusiveRich =
            def.supportedFormats?.length === 1 && def.supportedFormats[0] === 'rich';
          const isExclusiveV2 =
            def.supportedFormats?.length === 1 && def.supportedFormats[0] === 'v2';

          const dynamicItemCost = getDynamicNodeCost(
            {
              id: def.type,
              type: def.type,
              title: def.title,
              x: 0,
              y: 0,
              enabled: true,
              cost: def.cost,
              isUnderDevelopment: def.isUnderDevelopment,
              config: {
                messageFormat: scenarioFormat,
                ...(def.type === 'format_inline_buttons' ? { buttonsMode: 'ai_from_post' } : {})
              }
            } as WorkflowNode,
            effectiveCosts
          );
          const costText = def.isUnderDevelopment
            ? 'В разработке'
            : dynamicItemCost > 0
            ? formatIirkyCount(dynamicItemCost)
            : 'Бесплатно';

          return (
            <div
              key={def.type}
              onClick={() => onAddNode(def)}
              className={`bg-gradient-to-r from-sky-50/85 via-pink-50/85 via-orange-50/85 via-pink-50/85 to-sky-50/85 border border-pink-300 rounded-2xl p-3.5 space-y-2 transition-all cursor-pointer shadow-2xs hover:border-pink-400 hover:shadow-md ${
                def.isUnderDevelopment ? 'opacity-65 cursor-not-allowed' : ''
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="p-1.5 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white shadow-2xs shrink-0">
                    <IconComp size={16} />
                  </span>
                  <div className="min-w-0">
                    <h4 className="text-[14px] font-bold text-slate-900 truncate">{def.title}</h4>
                    <UnboxedMetaLine
                      items={[
                        costText,
                        ...(isExclusiveRich
                          ? ['Формат Rich']
                          : isExclusiveV2
                          ? ['Формат v2']
                          : [])
                      ]}
                    />
                  </div>
                </div>
              </div>

              <p className="text-[14px] text-slate-700 line-clamp-2">{def.description}</p>
            </div>
          );
        })}
      </div>
    </ScenarioModalShell>
  );
};

export const ScenarioConnectModal: React.FC<{
  isOpen: boolean;
  sourceNodeId: string | null;
  initialBranch?: 'yes' | 'no';
  nodes: WorkflowNode[];
  onClose: () => void;
  onConnect: (sourceId: string, targetId: string, branch?: 'yes' | 'no' | 'default') => void;
}> = ({ isOpen, sourceNodeId, initialBranch, nodes, onClose, onConnect }) => {
  const [selectedBranch, setSelectedBranch] = useState<'yes' | 'no'>(initialBranch || 'yes');

  useEffect(() => {
    setSelectedBranch(initialBranch || 'yes');
  }, [initialBranch, sourceNodeId, isOpen]);

  if (!isOpen || !sourceNodeId) return null;

  const sourceNode = nodes.find((n) => n.id === sourceNodeId);
  const isLogicFilter = sourceNode?.type === 'logic_filter';

  return (
    <ScenarioModalShell
      title={
        isLogicFilter
          ? `Подключить ветку блока «${sourceNode?.title}»`
          : 'Соединить с блоком ниже'
      }
      subtitle="Выберите целевой блок для передачи данных по цепочке"
      icon={<ArrowDown size={18} />}
      onClose={onClose}
    >
      {isLogicFilter && (
        <GradientSelect
          label="Какую ветку условия подключаем"
          value={selectedBranch}
          options={[
            { value: 'yes', label: 'Ветка «Да» — условие выполнено' },
            { value: 'no', label: 'Ветка «Нет» — иначе' }
          ]}
          onChange={(v) => setSelectedBranch(v as 'yes' | 'no')}
        />
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
        {nodes
          .filter(
            (n) =>
              n.id !== sourceNodeId &&
              n.type !== 'trigger_schedule' &&
              n.type !== 'trigger_manual' &&
              n.type !== 'trigger_telegram_webhook' &&
              n.type !== 'trigger_rss_feed'
          )
          .map((targetNode) => {
            const def = resolveNodeDef(targetNode.type);
            const IconComp = def?.icon || Bot;
            return (
              <button
                key={targetNode.id}
                type="button"
                onClick={() =>
                  onConnect(
                    sourceNodeId,
                    targetNode.id,
                    isLogicFilter ? selectedBranch : 'default'
                  )
                }
                className="w-full text-left bg-gradient-to-r from-sky-50/85 via-pink-50/85 via-orange-50/85 via-pink-50/85 to-sky-50/85 hover:opacity-95 border border-pink-300 hover:border-pink-400 p-3 rounded-2xl flex items-center justify-between gap-2 cursor-pointer shadow-2xs transition-all"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="p-1.5 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white shrink-0">
                    <IconComp size={15} />
                  </span>
                  <div className="min-w-0">
                    <div className="text-[14px] font-bold text-slate-900 truncate">
                      {targetNode.title}
                    </div>
                    <div className="text-[14px] text-slate-600 truncate">
                      {def?.categoryTitle}
                    </div>
                  </div>
                </div>
                <ArrowDown size={16} className="text-pink-600 shrink-0" />
              </button>
            );
          })}
      </div>
    </ScenarioModalShell>
  );
};
