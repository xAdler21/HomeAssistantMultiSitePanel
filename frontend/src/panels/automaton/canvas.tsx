// Leinwand als React-Insel (React Flow), nur in diesem Panel und erst beim Öffnen eines Schaltplans geladen.
// Sie zeigt nur an und meldet Bedienung zurück; Schaltplan, Auswahl und Rückgängig hält die Lit-Hülle.
import { createElement, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  Background, BackgroundVariant, BaseEdge, Controls, Handle, Position, ReactFlow, ReactFlowProvider, getBezierPath, useReactFlow,
  type Dimensions, type Edge, type EdgeChangeset, type EdgeProps, type Node, type NodeChangeset, type NodeProps, type XYPosition,
} from "@xyflow/react";
import baseCss from "@xyflow/react/dist/base.css" with { type: "text" };
import { BLOCK_MIME, type Circuit, type Link } from "./logic.ts";

/** Was ein Block zeigt; die Hülle rechnet es aus (Texte, Live-Wert, Prüfung). */
export interface NodeView {
  [key: string]: unknown;
  category: string;
  label: string;
  symbol: { icon?: string; text?: string };
  caption: string;
  inputs: { name: string; short: string; title: string }[];
  outputs: { name: string; title: string }[];
  on?: boolean;
  level?: "error" | "warning";
  open: boolean;
  forced?: boolean | null;
}

export interface CanvasProps {
  /** wechselt beim Öffnen eines Schaltplans: neue Ansicht, passend gezoomt */
  session: number;
  circuit: Circuit;
  views: Record<string, NodeView>;
  edgesOn: Record<string, boolean>;
  dim: boolean;
  readonly: boolean;
  selectMode: boolean;
  selection: { nodes: string[]; edges: string[] };
  onMove(positions: Record<string, [number, number]>, drag: number): void;
  onSelect(nodes: string[], edges: string[]): void;
  onConnect(link: Link): void;
  onDelete(nodes: string[], edges: string[]): void;
  onTap(id: string, wasSelected: boolean): void;
  onDrop(type: string, x: number, y: number): void;
}

type BlockNode = Node<NodeView>;
type Wire = Edge<{ on?: boolean }>;
interface Api {
  toFlow?: (p: XYPosition) => XYPosition;
}

const cx = (...names: unknown[]) => names.filter((n) => typeof n === "string" && n).join(" ");

function Block({ data, selected }: NodeProps<BlockNode>) {
  const d = data;
  return (
    <div className={cx("block", d.category, d.on && "on", d.level, selected && "sel")} title={d.label}>
      {d.inputs.map((p, i) => (
        <Handle key={p.name} id={p.name} type="target" position={Position.Left} title={p.title} className={cx(d.open && "open")} style={{ top: `${((i + 1) * 100) / (d.inputs.length + 1)}%` }}>
          {d.inputs.length > 1 ? <span className="port-label">{p.short}</span> : null}
        </Handle>
      ))}
      <div className="sym">{d.symbol.icon ? createElement("ha-icon", { icon: d.symbol.icon }) : d.symbol.text}</div>
      <div className="cap">{d.caption}</div>
      {d.outputs.map((p) => <Handle key={p.name} id={p.name} type="source" position={Position.Right} title={p.title} />)}
      {d.forced === true || d.forced === false ? <span className="forced">{d.forced ? "1" : "0"}</span> : null}
    </div>
  );
}

function Note({ data, selected }: NodeProps<BlockNode>) {
  return <div className={cx("sticky", selected && "sel")}>{data.caption || data.label}</div>;
}

function WireEdge(props: EdgeProps<Wire>) {
  const [path] = getBezierPath(props);
  return <BaseEdge id={props.id} path={path} className={cx("wire", props.data?.on && "on", props.selected && "sel")} />;
}

const nodeTypes = { block: Block, note: Note };
const edgeTypes = { wire: WireEdge };

function Canvas(p: CanvasProps & { api: Api }) {
  const rf = useReactFlow<BlockNode, Wire>();
  p.api.toFlow = rf.screenToFlowPosition;
  // React Flow braucht die gemessene Größe an jedem Block, die Positionen kommen aus dem Schaltplan
  const measured = useRef(new Map<string, Dimensions>());
  const [, remeasured] = useState(0);
  const drag = useRef(0);
  const selection = useRef({ nodes: new Set(p.selection.nodes), edges: new Set(p.selection.edges) });
  selection.current = { nodes: new Set(p.selection.nodes), edges: new Set(p.selection.edges) };

  const nodes: BlockNode[] = p.circuit.nodes.map((n) => ({
    id: n.id,
    type: n.type === "comment" ? "note" : "block",
    position: { x: n.position[0], y: n.position[1] },
    data: p.views[n.id],
    selected: selection.current.nodes.has(n.id),
    measured: measured.current.get(n.id),
  }));
  const edges: Wire[] = p.circuit.edges.map((e) => ({
    id: e.id, type: "wire", source: e.source, sourceHandle: e.source_port, target: e.target, targetHandle: e.target_port,
    selected: selection.current.edges.has(e.id), data: { on: p.edgesOn[e.id] },
  }));

  // Auswahl von Blöcken und Leitungen kommt in zwei Aufrufen im selben Takt: über die Ref zusammenführen
  const select = (kind: "nodes" | "edges", changes: { id: string; selected: boolean }[]) => {
    if (!changes.length) return;
    const next = new Set(selection.current[kind]);
    for (const c of changes) {
      if (c.selected) next.add(c.id);
      else next.delete(c.id);
    }
    selection.current = { ...selection.current, [kind]: next };
    p.onSelect([...selection.current.nodes], [...selection.current.edges]);
  };

  const onNodesChange = (changes: NodeChangeset<BlockNode>) => {
    let resized = false;
    for (const c of changes.getByType("dimensions")) {
      if (c.dimensions) {
        measured.current.set(c.id, c.dimensions);
        resized = true;
      }
    }
    const moved = changes.getByType("position").filter((c) => c.position);
    if (moved.length && !p.readonly) p.onMove(Object.fromEntries(moved.map((c) => [c.id, [c.position!.x, c.position!.y]])), drag.current);
    select("nodes", changes.getByType("select"));
    if (resized) remeasured((v) => v + 1);
  };

  return (
    <div
      className={cx("flow", p.dim && "dim")}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes(BLOCK_MIME)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "copy";
      }}
      onDrop={(e) => {
        const type = e.dataTransfer.getData(BLOCK_MIME);
        if (!type || p.readonly) return;
        e.preventDefault();
        const at = rf.screenToFlowPosition({ x: e.clientX, y: e.clientY });
        p.onDrop(type, at.x, at.y);
      }}
    >
      <ReactFlow<BlockNode, Wire>
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        onNodesChange={onNodesChange}
        onEdgesChange={(changes: EdgeChangeset<Wire>) => select("edges", changes.getByType("select"))}
        onConnect={(c) => p.onConnect(c)}
        onDelete={({ nodes: n, edges: e }) => p.onDelete(n.map((x) => x.id), e.map((x) => x.id))}
        onNodeClick={(_e, node) => p.onTap(node.id, !!node.selected)}
        onNodeDragStart={() => drag.current++}
        onSelectionDragStart={() => drag.current++}
        nodesDraggable={!p.readonly}
        nodesConnectable={!p.readonly}
        elementsSelectable={!p.readonly}
        deleteKeyCode={p.readonly ? null : ["Delete", "Backspace"]}
        selectionOnDrag={p.selectMode}
        panOnDrag={!p.selectMode}
        snapToGrid
        snapGrid={[20, 20]}
        minZoom={0.2}
        maxZoom={2.5}
        fitView
        fitViewOptions={{ padding: "40px", maxZoom: 1.2 }}
        forceColorMode="dark"
      >
        <Background variant={BackgroundVariant.Lines} gap={20} color="#262a31" />
        <Controls showInteractive={false} />
      </ReactFlow>
    </div>
  );
}

export interface CanvasHandle {
  update(props: CanvasProps): void;
  /** Mitte des sichtbaren Bereichs in Leinwand-Koordinaten (Antippen in der Palette) */
  center(): XYPosition;
  unmount(): void;
}

/** Hängt die Leinwand in `host` (im Shadow DOM des Panels); die Grundstile von React Flow kommen mit. */
export function mountCanvas(host: HTMLElement, props: CanvasProps): CanvasHandle {
  const style = Object.assign(document.createElement("style"), { textContent: baseCss });
  const el = Object.assign(document.createElement("div"), { className: "flow-root" });
  host.append(style, el);
  const root = createRoot(el);
  const api: Api = {};
  const render = (p: CanvasProps) =>
    root.render(
      <ReactFlowProvider key={p.session}>
        <Canvas {...p} api={api} />
      </ReactFlowProvider>,
    );
  render(props);
  return {
    update: render,
    center: () => {
      const r = el.getBoundingClientRect();
      return api.toFlow?.({ x: r.left + r.width / 2, y: r.top + r.height / 2 }) ?? { x: 0, y: 0 };
    },
    unmount: () => {
      root.unmount();
      style.remove();
      el.remove();
    },
  };
}
