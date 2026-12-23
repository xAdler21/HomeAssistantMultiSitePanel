// Zeichenfläche des Whiteboards als React-Insel (React Flow), erst beim Öffnen des Bereichs Energie geladen.
// Sie zeigt nur an und meldet Bedienung zurück; Plätze und Regeln rechnet der Rust-Kern (energy_board, energy_move …).
import { createElement, useEffect, useRef, useState, type CSSProperties } from "react";
import { createRoot } from "react-dom/client";
import {
  Background, BackgroundVariant, BaseEdge, Controls, Handle, Position, ReactFlow, ReactFlowProvider, getBezierPath, useReactFlow,
  type Dimensions, type Edge, type EdgeChangeset, type EdgeProps, type Node, type NodeChangeset, type NodeProps, type XYPosition,
} from "@xyflow/react";
import baseCss from "@xyflow/react/dist/base.css" with { type: "text" };

export interface BoardNode {
  [key: string]: unknown;
  id: string;
  group: boolean;
  x: number;
  y: number;
  width: number;
  height: number;
  icon: string;
  name: string;
  caption: string;
  /** Farbe des Mediums */
  color: string;
  /** ohne Messung oder geplant: gestrichelt */
  open: boolean;
  /** nicht in den Dashboards: ausgegraut */
  hidden: boolean;
  level?: "error" | "warning";
}

export interface BoardView {
  /** wechselt mit dem Reiter: neue Ansicht, passend gezoomt */
  session: string;
  nodes: BoardNode[];
  edges: { from: string; to: string; color: string; hidden: boolean }[];
  selected: string[];
  removeLabel: string;
  /** `done`: losgelassen */
  onMove(positions: Record<string, [number, number]>, done: boolean): void;
  /** Pfeiltasten: nur ein neuer Platz, die Zugehörigkeit zu Gruppen bleibt */
  onNudge(positions: Record<string, [number, number]>): void;
  onSelect(ids: string[]): void;
  onConnect(from: string, to: string): void;
  onDelete(nodes: string[], edges: { from: string; to: string }[]): void;
}

type Item = Node<BoardNode>;
type Wire = Edge<{ color: string; hidden: boolean; label: string; remove(): void }>;
interface Api {
  toFlow?: (p: XYPosition) => XYPosition;
}

const cx = (...names: unknown[]) => names.filter((n) => typeof n === "string" && n).join(" ");
const tint = (color: string) => ({ "--c": color }) as CSSProperties;

function Box({ data: d, selected }: NodeProps<Item>) {
  return (
    <div className={cx("box", d.open && "open", d.hidden && "off", d.level, selected && "sel")} style={tint(d.color)} title={d.name}>
      <Handle type="target" position={Position.Left} />
      <span className="icon">{createElement("ha-icon", { icon: d.icon })}</span>
      <span className="text">
        <span className="name">{d.name}</span>
        <span className="caption">{d.caption}</span>
      </span>
      {d.hidden && createElement("ha-icon", { icon: "mdi:eye-off-outline", class: "eye" })}
      <Handle type="source" position={Position.Right} />
    </div>
  );
}

function Frame({ data: d, selected }: NodeProps<Item>) {
  return (
    <div className={cx("frame", d.hidden && "off", d.level, selected && "sel")} style={tint(d.color)} title={d.name}>
      <Handle type="target" position={Position.Left} />
      <span className="name">{d.name}</span>
      <span className="caption">{d.caption}</span>
      {d.hidden && createElement("ha-icon", { icon: "mdi:eye-off-outline", class: "eye" })}
    </div>
  );
}

function WireEdge(props: EdgeProps<Wire>) {
  const [path, x, y] = getBezierPath(props);
  const { data } = props;
  return (
    <g style={tint(data?.color ?? "currentColor")}>
      <BaseEdge id={props.id} path={path} interactionWidth={32} className={cx("wire", data?.hidden && "off", props.selected && "sel")} />
      {props.selected && data ? (
        <g className="cut nopan" role="button" aria-label={data.label} transform={`translate(${x} ${y})`} onClick={data.remove}>
          <title>{data.label}</title>
          <circle r="22" className="hit" />
          <circle r="13" />
          <path d="M-4.5 -4.5L4.5 4.5M4.5 -4.5L-4.5 4.5" />
        </g>
      ) : null}
    </g>
  );
}

const FIT = { padding: "32px", maxZoom: 1 } as const;
const nodeTypes = { box: Box, frame: Frame };
const edgeTypes = { wire: WireEdge };

function Canvas(p: BoardView & { api: Api }) {
  const rf = useReactFlow<Item, Wire>();
  p.api.toFlow = rf.screenToFlowPosition;
  // React Flow braucht die gemessene Größe an jedem Knoten, die Plätze kommen aus dem Kern
  const measured = useRef(new Map<string, Dimensions>());
  const [, remeasured] = useState(0);
  const [wire, setWire] = useState("");
  const moved = useRef<"" | "drag" | "key">("");
  const host = useRef<HTMLDivElement>(null);
  const selection = useRef(new Set(p.selected));
  selection.current = new Set(p.selected);

  // Neues einblenden, wenn es außerhalb des Ausschnitts landet
  const count = useRef(p.nodes.length);
  useEffect(() => {
    if (p.nodes.length > count.current) requestAnimationFrame(() => void rf.fitView({ ...FIT, duration: 300 }));
    count.current = p.nodes.length;
  }, [p.nodes.length, rf]);

  // Fläche wird schmaler oder breiter (Formular daneben, Fenster): wieder alles zeigen
  useEffect(() => {
    let width = 0; // nur die Breite: Die Höhe ändert auch eine Bildschirmtastatur
    const size = new ResizeObserver(([e]) => {
      if (e.contentRect.width !== width) void rf.fitView(FIT);
      width = e.contentRect.width;
    });
    size.observe(host.current!);
    return () => size.disconnect();
  }, [rf]);

  // Ein Knoten von außen gewählt (neu eingefügt): Entf darf nicht auch noch die alte Linie treffen
  const picked = p.selected.join();
  useEffect(() => {
    if (picked) setWire("");
  }, [picked]);

  // Rahmen zuerst: sie liegen unter ihren Mitgliedern
  const nodes: Item[] = [...p.nodes]
    .sort((a, b) => Number(b.group) - Number(a.group))
    .map((n) => ({
      id: n.id,
      type: n.group ? "frame" : "box",
      position: { x: n.x, y: n.y },
      width: n.width,
      height: n.height,
      zIndex: n.group ? 0 : 2,
      data: n,
      selected: selection.current.has(n.id),
      measured: measured.current.get(n.id),
    }));
  const edges: Wire[] = p.edges.map((e) => {
    const id = `${e.from}>${e.to}`;
    return {
      id, type: "wire", source: e.from, target: e.to, zIndex: 1, selected: id === wire,
      data: { color: e.color, hidden: e.hidden, label: p.removeLabel, remove: () => (setWire(""), p.onDelete([], [e])) },
    };
  });

  const onNodesChange = (changes: NodeChangeset<Item>) => {
    let resized = false;
    for (const c of changes.getByType("dimensions")) {
      if (c.dimensions) {
        measured.current.set(c.id, c.dimensions);
        resized = true;
      }
    }
    const at = (dragging: boolean) => {
      const list = changes.getByType("position").filter((c) => c.position && !!c.dragging === dragging);
      return Object.fromEntries(list.map((c): [string, [number, number]] => [c.id, [c.position!.x, c.position!.y]]));
    };
    const [dragged, placed] = [at(true), at(false)];
    if (Object.keys(dragged).length) {
      moved.current = "drag";
      p.onMove(dragged, false);
    }
    // Ende des Ziehens (auch vom zweiten Finger abgebrochen) oder ein Schritt mit den Pfeiltasten
    if (moved.current && Object.keys(placed).length) {
      if (moved.current === "key") p.onNudge(placed);
      else p.onMove(placed, true);
      moved.current = "";
    }
    const select = changes.getByType("select");
    if (select.length) {
      const next = new Set(selection.current);
      for (const c of select) {
        if (c.selected) next.add(c.id);
        else next.delete(c.id);
      }
      selection.current = next;
      p.onSelect([...next]);
    }
    if (resized) remeasured((v) => v + 1);
  };
  return (
    <div className="flow" ref={host} onKeyDownCapture={(e) => void (e.key.startsWith("Arrow") && (moved.current ||= "key"))}>
      <ReactFlow<Item, Wire>
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        onNodesChange={onNodesChange}
        onEdgesChange={(changes: EdgeChangeset<Wire>) => {
          for (const c of changes.getByType("select")) setWire((now) => (c.selected ? c.id : now === c.id ? "" : now));
        }}
        onConnect={(c) => p.onConnect(c.source, c.target)}
        onConnectStart={(start) => {
          // React Flow hört nur im Shadow DOM zu: Loslassen außerhalb der Fläche hineinreichen, sonst hängt die Leitung an der Maus
          if ("touches" in start) return;
          const release = (e: MouseEvent) => {
            const el = host.current;
            if (!el || e.composedPath().includes(el)) return;
            for (const type of ["mousemove", "mouseup"]) el.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX: e.clientX, clientY: e.clientY }));
          };
          window.addEventListener("mouseup", release, { once: true, capture: true });
        }}
        onConnectEnd={(event, state) => {
          // Auch auf dem Knoten oder Rahmen losgelassen, nicht nur genau auf seinem Punkt
          if (state.isValid || !state.fromNode) return;
          const at = "changedTouches" in event ? event.changedTouches[0] : event;
          const root = host.current?.getRootNode() as ShadowRoot | undefined;
          const hit = root?.elementsFromPoint(at.clientX, at.clientY).find((el) => el.closest(".react-flow__node"));
          const id = hit?.closest<HTMLElement>(".react-flow__node")?.dataset.id;
          if (!id || id === state.fromNode.id) return;
          if (state.fromHandle?.type === "target") p.onConnect(id, state.fromNode.id);
          else p.onConnect(state.fromNode.id, id);
        }}
        onDelete={({ nodes: n, edges: e }) => p.onDelete(n.map((x) => x.id), e.map((x) => ({ from: x.source, to: x.target })))}
        deleteKeyCode={["Delete", "Backspace"]}
        connectionRadius={40}
        connectOnClick={false}
        nodeDragThreshold={8}
        elevateNodesOnSelect={false}
        snapToGrid
        snapGrid={[20, 20]}
        minZoom={0.2}
        maxZoom={2}
        fitView
        fitViewOptions={FIT}
        forceColorMode="light"
      >
        <Background variant={BackgroundVariant.Dots} gap={20} size={1.5} color="var(--divider-color, #ccc)" />
        <Controls showInteractive={false} />
      </ReactFlow>
    </div>
  );
}

export interface BoardHandle {
  update(view: BoardView): void;
  /** Mitte des sichtbaren Bereichs (neue Knoten) */
  center(): XYPosition;
  unmount(): void;
}

export function mountBoard(host: HTMLElement, view: BoardView): BoardHandle {
  const style = Object.assign(document.createElement("style"), { textContent: baseCss });
  const el = Object.assign(document.createElement("div"), { className: "flow-root" });
  host.append(style, el);
  const root = createRoot(el);
  const api: Api = {};
  const render = (v: BoardView) =>
    root.render(
      <ReactFlowProvider key={v.session}>
        <Canvas {...v} api={api} />
      </ReactFlowProvider>,
    );
  render(view);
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
