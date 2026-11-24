import { useMemo, useState } from "react";
import { divide, formatPrefix, ipv4Details, parsePrefix, planSubnets, type Prefix, PrefixError, usableHosts } from "@synecc/ddi-model";

/** M11.1 subnet planner: best-fit VLSM for IPv4 and IPv6 plus a divide/join calculator. Runs in the browser; nothing is sent anywhere. */
interface Row { name: string; hosts: string }

const EXAMPLE_ROWS: Row[] = [
  { name: "Users", hosts: "400" }, { name: "Voice", hosts: "200" }, { name: "Wi-Fi corporate", hosts: "500" },
  { name: "Servers", hosts: "60" }, { name: "Management", hosts: "30" }
];

export function SubnetPlanner() {
  const [container, setContainer] = useState("10.40.0.0/20");
  const [used, setUsed] = useState("10.40.0.0/24");
  const [rows, setRows] = useState<Row[]>(EXAMPLE_ROWS);

  const result = useMemo(() => {
    try {
      const c = parsePrefix(container);
      const u = used.split(/[\s,;]+/).filter(Boolean).map(x => parsePrefix(x, false));
      const requests = rows.filter(r => r.name.trim() && r.hosts.trim()).map(r => {
        const v = r.hosts.trim();
        return v.startsWith("/") ? { name: r.name, length: Number(v.slice(1)) } : { name: r.name, hosts: Number(v) };
      });
      return { plan: planSubnets(c, u, requests), error: null as string | null };
    } catch (e) {
      return { plan: null, error: e instanceof PrefixError ? e.message : "Check the values entered." };
    }
  }, [container, used, rows]);

  return (
    <section className="planner">
      <h1>Subnet planner</h1>
      <p className="lead">Plan new networks inside a block. Requests are placed largest first in the smallest free block that fits; IPv6 is rounded to nibble boundaries. Example values are filled in; nothing is saved or sent to any platform.</p>
      <div className="form">
        <label>Container block<input value={container} onChange={e => setContainer(e.target.value)} spellCheck={false} /></label>
        <label>Already used (one per line or comma)<textarea value={used} onChange={e => setUsed(e.target.value)} rows={3} spellCheck={false} /></label>
      </div>
      <table className="grid">
        <thead><tr><th>Network name</th><th>Hosts needed (or /length)</th><th /></tr></thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              <td><input aria-label={`Name ${i + 1}`} value={r.name} onChange={e => setRows(rows.map((x, j) => j === i ? { ...x, name: e.target.value } : x))} /></td>
              <td><input aria-label={`Hosts ${i + 1}`} value={r.hosts} onChange={e => setRows(rows.map((x, j) => j === i ? { ...x, hosts: e.target.value } : x))} /></td>
              <td><button onClick={() => setRows(rows.filter((_, j) => j !== i))} aria-label={`Remove row ${i + 1}`}>×</button></td>
            </tr>
          ))}
        </tbody>
      </table>
      <button className="add" onClick={() => setRows([...rows, { name: "", hosts: "" }])}>Add network</button>

      {result.error && <p className="error" role="alert">{result.error}</p>}
      {result.plan && (
        <>
          <h2>Proposed subnets</h2>
          <table className="grid">
            <thead><tr><th>Network</th><th>Subnet</th><th>Usable</th><th>Mask</th><th>First host</th><th>Last host</th></tr></thead>
            <tbody>
              {result.plan.allocations.map(a => {
                const d = a.prefix.family === 4 ? ipv4Details(a.prefix) : null;
                return <tr key={a.cidr}><td>{a.name}</td><td className="mono">{a.cidr}</td><td>{d ? d.usableHosts : usableHosts(a.prefix).toString()}</td><td className="mono">{d?.mask ?? "-"}</td><td className="mono">{d?.firstHost ?? "-"}</td><td className="mono">{d?.lastHost ?? "-"}</td></tr>;
              })}
            </tbody>
          </table>
          {result.plan.unallocated.length > 0 && <ul className="warn">{result.plan.unallocated.map(u => <li key={u.name}>{u.name}: {u.reason}</li>)}</ul>}
          <p className="muted">Free after this plan: <span className="mono">{result.plan.remainingFree.map(formatPrefix).join(", ") || "none"}</span></p>
        </>
      )}
      <DivideJoin start={container} />
    </section>
  );
}

/** Divide/join calculator in the style of the Visual Subnet Calculator. */
function DivideJoin({ start }: { start: string }) {
  const root = useMemo(() => { try { return parsePrefix(start); } catch { return null; } }, [start]);
  const [blocks, setBlocks] = useState<Prefix[] | null>(null);
  const list = blocks && root && blocks[0]?.family === root.family ? blocks : root ? [root] : [];
  if (!root) return null;
  const join = (i: number) => {
    const a = list[i], b = list[i + 1];
    if (!a || !b || a.length !== b.length || a.length === 0) return;
    const parent = parsePrefix(`${formatPrefix(a).split("/")[0]}/${a.length - 1}`, false);
    if (parent.network !== a.network) return;
    setBlocks([...list.slice(0, i), parent, ...list.slice(i + 2)]);
  };
  return (
    <>
      <h2>Divide and join</h2>
      <table className="grid">
        <thead><tr><th>Subnet</th><th>Addresses</th><th /></tr></thead>
        <tbody>
          {list.map((p, i) => (
            <tr key={formatPrefix(p)}>
              <td className="mono">{formatPrefix(p)}</td>
              <td>{p.family === 4 ? Number(usableHosts(p)).toLocaleString("en-GB") + " usable" : "/" + p.length}</td>
              <td>
                <button onClick={() => setBlocks([...list.slice(0, i), ...divide(p), ...list.slice(i + 1)])} disabled={p.length >= (p.family === 4 ? 32 : 128)}>Divide</button>
                {" "}<button onClick={() => join(i)} disabled={!list[i + 1] || list[i + 1]!.length !== p.length}>Join with next</button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <button className="add" onClick={() => setBlocks(null)}>Reset</button>
    </>
  );
}
