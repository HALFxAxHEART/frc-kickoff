import { useQuery } from "@tanstack/react-query";
import { useTRPC } from "../../lib/trpc";

export function FirstTimePanel() {
  const trpc = useTRPC();
  const { data } = useQuery(trpc.cnc.testCoupon.queryOptions());
  return (
    <details className="card cnc-first">
      <summary>First time on the machine?</summary>
      <ol className="cnc-steps">
        <li>Do an <strong>air cut</strong> of any program first: raise Z and watch the whole path run with the spindle off.</li>
        <li>Cut the <strong>test coupon</strong> below on a scrap piece of the same material.</li>
        <li>Measure the bores, then enter the offset that fit best in <em>Settings</em> (top right).</li>
        <li>Only then cut a real part. Feeds and speeds here are starting values, verify on scrap.</li>
      </ol>
      {data?.map((c) => (
        <div key={c.id} className="cnc-coupon">
          <h3>{c.title}</h3>
          <p className="muted cnc-small">
            {c.material}, {c.thickness} in thick, {c.size.x} × {c.size.y} in. {c.bores.length} bores to measure.
          </p>
          <div className="cnc-actions-row">
            <a className="button primary" href={c.gcodeUrl} download>Coupon G-code (.ngc)</a>
            <a className="button" href={c.pdfUrl} download>Coupon sheet (PDF)</a>
          </div>
          {c.notes.map((n, i) => (
            <p key={i} className="muted cnc-small">{n}</p>
          ))}
        </div>
      ))}
    </details>
  );
}
