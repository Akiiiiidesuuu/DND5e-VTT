import React, { useEffect, useMemo, useRef } from 'react';
import {
  Background,
  Controls,
  Handle,
  MarkerType,
  Position,
  ReactFlow,
  type Edge,
  type Node,
  type NodeProps,
  type ReactFlowInstance,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { CheckCircle2, Circle, MapPin } from 'lucide-react';
import type { ModuleScene, SceneStatus } from '@dnd-vtt/shared';
import { RichTooltip } from '../common/RichTooltip';

interface SceneNodeData extends Record<string, unknown> {
  scene: ModuleScene;
  isSelected: boolean;
  isActiveRoomScene: boolean;
  isSearchMatch: boolean;
  hasActiveSearch: boolean;
  onToggleComplete: (sceneId: string, nextStatus: SceneStatus) => void;
}

const SceneFlowNode: React.FC<NodeProps> = ({ data }) => {
  const { scene, isSelected, isActiveRoomScene, isSearchMatch, hasActiveSearch, onToggleComplete } =
    data as SceneNodeData;
  const isCompleted = scene.status === 'completed';

  return (
    <div
      className={`w-56 rounded-xl border-2 p-2.5 shadow-xl transition ${
        isActiveRoomScene
          ? 'border-gold-400 bg-gradient-to-br from-gold-600/25 via-obsidian-900 to-obsidian-950 shadow-gold'
          : isSelected
            ? 'border-sky-400 bg-obsidian-850'
            : isSearchMatch
              ? 'border-amber-400 bg-amber-950/40 ring-2 ring-amber-400/50'
              : isCompleted
                ? 'border-emerald-600/60 bg-obsidian-900/90 opacity-85'
                : 'border-obsidian-700 bg-obsidian-900/95 hover:border-gold-500/50'
      } ${hasActiveSearch && !isSearchMatch && !isSelected ? 'opacity-35' : ''}`}
    >
      <Handle type="target" position={Position.Top} className="!bg-gold-400 !w-2.5 !h-2.5" />

      <div className="flex items-start justify-between gap-1.5">
        <div className="min-w-0">
          <div className="truncate text-[10px] font-semibold uppercase tracking-wider text-gold-400/90">
            {scene.chapter || '场景'}
          </div>
          <RichTooltip title={scene.title} meta={scene.chapter || '场景'} content={scene.readAloud || scene.title}>
            <div className="mt-0.5 line-clamp-2 text-xs font-bold text-slate-100">
              {scene.title}
            </div>
          </RichTooltip>
        </div>

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onToggleComplete(scene.id, isCompleted ? 'unvisited' : 'completed');
          }}
          title={isCompleted ? '取消已完成标记' : '标记为已走过'}
          className="shrink-0 rounded-full p-0.5 text-slate-400 hover:text-emerald-400"
        >
          {isCompleted ? (
            <CheckCircle2 className="h-4 w-4 text-emerald-400" />
          ) : (
            <Circle className="h-4 w-4" />
          )}
        </button>
      </div>

      <div className="mt-2 flex items-center justify-between text-[10px]">
        {isActiveRoomScene ? (
          <span className="inline-flex items-center gap-1 rounded bg-gold-500/25 px-1.5 py-0.5 font-bold text-gold-300">
            <MapPin className="h-2.5 w-2.5" />
            当前进行中
          </span>
        ) : isCompleted ? (
          <span className="text-emerald-400">✓ 已走过</span>
        ) : (
          <span className="text-slate-500">未触发</span>
        )}
        <span className="text-slate-400">
          {scene.branches.length > 0 ? `${scene.branches.length} 条分支` : '终节点'}
        </span>
      </div>

      <Handle type="source" position={Position.Bottom} className="!bg-gold-400 !w-2.5 !h-2.5" />
    </div>
  );
};

const nodeTypes = { sceneNode: SceneFlowNode };

interface Props {
  scenes: ModuleScene[];
  selectedSceneId: string | null;
  activeSceneId: string | null;
  matchedSceneIds?: string[];
  hasActiveSearch?: boolean;
  focusTrigger?: number;
  onSelectScene: (sceneId: string) => void;
  onToggleComplete: (sceneId: string, nextStatus: SceneStatus) => void;
}

export const StoryFlowGraph: React.FC<Props> = ({
  scenes,
  selectedSceneId,
  activeSceneId,
  matchedSceneIds,
  hasActiveSearch = false,
  focusTrigger = 0,
  onSelectScene,
  onToggleComplete,
}) => {
  const rfRef = useRef<ReactFlowInstance | null>(null);
  const matchSet = useMemo(() => new Set(matchedSceneIds || []), [matchedSceneIds]);
  const { nodes, edges } = useMemo(() => {
    // Simple BFS layered DAG layout
    const inDegree = new Map<string, number>();
    scenes.forEach((s) => inDegree.set(s.id, 0));
    scenes.forEach((s) => {
      s.branches.forEach((b) => {
        if (inDegree.has(b.targetSceneId)) {
          inDegree.set(b.targetSceneId, (inDegree.get(b.targetSceneId) || 0) + 1);
        }
      });
    });

    const depth = new Map<string, number>();
    const queue: string[] = [];
    scenes.forEach((s) => {
      if ((inDegree.get(s.id) || 0) === 0) {
        depth.set(s.id, 0);
        queue.push(s.id);
      }
    });
    if (queue.length === 0 && scenes.length > 0) {
      depth.set(scenes[0].id, 0);
      queue.push(scenes[0].id);
    }

    while (queue.length > 0) {
      const curr = queue.shift()!;
      const currDepth = depth.get(curr) || 0;
      const sc = scenes.find((s) => s.id === curr);
      if (!sc) continue;
      for (const br of sc.branches) {
        const nextDepth = currDepth + 1;
        if (!depth.has(br.targetSceneId) || (depth.get(br.targetSceneId) || 0) < nextDepth) {
          if (nextDepth <= scenes.length) {
            depth.set(br.targetSceneId, nextDepth);
            queue.push(br.targetSceneId);
          }
        }
      }
    }

    // Assign unreached nodes
    scenes.forEach((s, idx) => {
      if (!depth.has(s.id)) depth.set(s.id, idx);
    });

    const byLayer = new Map<number, ModuleScene[]>();
    scenes.forEach((s) => {
      const d = depth.get(s.id) || 0;
      const arr = byLayer.get(d) || [];
      arr.push(s);
      byLayer.set(d, arr);
    });

    const computedNodes: Node[] = [];
    byLayer.forEach((layerScenes, layerIdx) => {
      const totalWidth = (layerScenes.length - 1) * 265;
      layerScenes.forEach((s, i) => {
        computedNodes.push({
          id: s.id,
          type: 'sceneNode',
          position: {
            x: 160 + i * 265 - totalWidth / 2,
            y: 36 + layerIdx * 155,
          },
          data: {
            scene: s,
            isSelected: s.id === selectedSceneId,
            isActiveRoomScene: s.id === activeSceneId,
            isSearchMatch: hasActiveSearch && matchSet.has(s.id),
            hasActiveSearch,
            onToggleComplete,
          } satisfies SceneNodeData,
        });
      });
    });

    const computedEdges: Edge[] = [];
    scenes.forEach((s) => {
      s.branches.forEach((b, idx) => {
        if (!scenes.some((t) => t.id === b.targetSceneId)) return;
        computedEdges.push({
          id: `${s.id}->${b.targetSceneId}-${idx}`,
          source: s.id,
          target: b.targetSceneId,
          label: b.label.length > 14 ? `${b.label.slice(0, 14)}…` : b.label,
          animated: s.id === activeSceneId,
          style: {
            stroke: s.id === activeSceneId ? '#e2be58' : '#64748b',
            strokeWidth: s.id === activeSceneId ? 2.2 : 1.5,
          },
          labelStyle: { fill: '#e2e8f0', fontSize: 10, fontWeight: 600 },
          labelBgStyle: { fill: '#0f131c', fillOpacity: 0.9 },
          markerEnd: {
            type: MarkerType.ArrowClosed,
            color: s.id === activeSceneId ? '#e2be58' : '#64748b',
          },
        });
      });
    });

    return { nodes: computedNodes, edges: computedEdges };
  }, [scenes, selectedSceneId, activeSceneId, matchSet, hasActiveSearch, onToggleComplete]);

  const nodesRef = useRef(nodes);
  nodesRef.current = nodes;

  useEffect(() => {
    if (!focusTrigger || !selectedSceneId || !rfRef.current) return;
    const node = nodesRef.current.find((n) => n.id === selectedSceneId);
    if (node) {
      rfRef.current.setCenter(node.position.x + 112, node.position.y + 52, {
        zoom: 1,
        duration: 320,
      });
    }
    // Only re-center when DM explicitly triggers focus/search/history navigation — never hijack on background store updates!
  }, [focusTrigger, selectedSceneId]);

  return (
    <div className="h-full w-full">
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        onInit={(inst) => {
          rfRef.current = inst;
        }}
        onNodeClick={(_evt, node) => onSelectScene(node.id)}
        fitView
        fitViewOptions={{ padding: 0.25 }}
        proOptions={{ hideAttribution: true }}
      >
        <Background color="#253046" gap={20} size={1} />
        <Controls showInteractive={false} />
      </ReactFlow>
    </div>
  );
};
