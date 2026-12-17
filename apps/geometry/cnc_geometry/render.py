"""PNG renders (matplotlib, headless): `iso` shaded 3D view, `top` flat 2D drawing."""
from __future__ import annotations

import base64
import io
import math
import os
import sys

os.environ.setdefault("MPLCONFIGDIR", "/tmp/mpl")
import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
from matplotlib.collections import LineCollection, PolyCollection
from matplotlib.patches import PathPatch
from matplotlib.path import Path as MPath
from mpl_toolkits.mplot3d.art3d import Line3DCollection, Poly3DCollection
from OCP.BRep import BRep_Tool
from OCP.BRepAdaptor import BRepAdaptor_Curve
from OCP.BRepMesh import BRepMesh_IncrementalMesh
from OCP.GCPnts import GCPnts_QuasiUniformDeflection
from OCP.TopAbs import TopAbs_EDGE, TopAbs_REVERSED
from OCP.TopLoc import TopLoc_Location
from OCP.TopoDS import TopoDS, TopoDS_Shape

from .occ import MM, bbox_mm, explore, faces_of
from .report import ArcSegment, Loop, Renders

BG = "#0f1115"
PART = np.array([0.78, 0.81, 0.85])
EDGE = "#3a4150"
W, H, DPI = 8.0, 6.0, 100
MAX_TRIANGLES = 120000  # a bigger mesh would not fit in the analysis child's memory


def _png(fig) -> str:
    buf = io.BytesIO()
    fig.savefig(buf, format="png", dpi=DPI, facecolor=BG)
    plt.close(fig)
    return base64.b64encode(buf.getvalue()).decode("ascii")


def _mesh(shape: TopoDS_Shape) -> np.ndarray:
    x0, y0, z0, x1, y1, z1 = bbox_mm(shape)
    diag = math.sqrt((x1 - x0) ** 2 + (y1 - y0) ** 2 + (z1 - z0) ** 2)
    BRepMesh_IncrementalMesh(shape, max(0.02, diag * 0.0006), False, 0.35, False)
    tris: list[list[list[float]]] = []
    for face in faces_of(shape):
        loc = TopLoc_Location()
        tri = BRep_Tool.Triangulation_s(face, loc)
        if tri is None:
            continue
        trsf = loc.Transformation()
        rev = face.Orientation() == TopAbs_REVERSED
        nodes = [tri.Node(i).Transformed(trsf) for i in range(1, tri.NbNodes() + 1)]
        for i in range(1, tri.NbTriangles() + 1):
            a, b, c = tri.Triangle(i).Get()
            if rev:
                b, c = c, b
            tris.append([[nodes[k - 1].X(), nodes[k - 1].Y(), nodes[k - 1].Z()] for k in (a, b, c)])
    return np.array(tris) / MM


def _edges(shape: TopoDS_Shape) -> list[np.ndarray]:
    out: list[np.ndarray] = []
    for e in explore(shape, TopAbs_EDGE):
        ad = BRepAdaptor_Curve(TopoDS.Edge_s(e))
        try:
            s = GCPnts_QuasiUniformDeflection(ad, 0.05, ad.FirstParameter(), ad.LastParameter())
            if s.IsDone() and s.NbPoints() >= 2:
                out.append(np.array([[s.Value(i + 1).X(), s.Value(i + 1).Y(), s.Value(i + 1).Z()] for i in range(s.NbPoints())]) / MM)
        except Exception as e:  # one unmeasurable edge should not lose the picture, but say so
            print(f"render: skipped an edge: {e!r}", file=sys.stderr)
    return out


def _subdivide(tris: np.ndarray, max_edge: float, cap: int = 40000) -> np.ndarray:
    """Split long triangles so matplotlib's per-triangle depth sort doesn't mis-order big faces."""
    for _ in range(12):
        e = np.stack([np.linalg.norm(tris[:, (i + 1) % 3] - tris[:, i], axis=1) for i in range(3)], axis=1)
        longest = e.argmax(axis=1)
        big = e.max(axis=1) > max_edge
        if not big.any() or len(tris) > cap:
            break
        keep = tris[~big]
        t = tris[big]
        k = longest[big]
        idx = np.arange(len(t))
        a = t[idx, k]
        b = t[idx, (k + 1) % 3]
        c = t[idx, (k + 2) % 3]
        m = (a + b) / 2
        tris = np.concatenate([keep, np.stack([a, m, c], axis=1), np.stack([m, b, c], axis=1)])
    return tris


def render_iso(shape: TopoDS_Shape) -> str:
    tris = _mesh(shape)
    if len(tris) == 0:
        raise ValueError("nothing to draw")
    if len(tris) > MAX_TRIANGLES:
        raise ValueError(f"too many triangles to draw safely ({len(tris)})")
    ext = tris.reshape(-1, 3).max(axis=0) - tris.reshape(-1, 3).min(axis=0)
    tris = _subdivide(tris, max(float(ext.max()) / 30, 0.05))
    n = np.cross(tris[:, 1] - tris[:, 0], tris[:, 2] - tris[:, 0])
    ln = np.linalg.norm(n, axis=1, keepdims=True)
    n = n / np.where(ln == 0, 1, ln)
    light = np.array([-0.35, -0.5, 0.8])
    light /= np.linalg.norm(light)
    shade = 0.5 + 0.5 * np.clip(n @ light, 0, 1) ** 0.8
    cols = np.clip(PART[None, :] * shade[:, None], 0, 1)
    fig = plt.figure(figsize=(W, H), facecolor=BG)
    ax = fig.add_subplot(111, projection="3d", facecolor=BG)
    ax.add_collection3d(Poly3DCollection(tris, facecolors=cols, edgecolors="none", linewidths=0, antialiaseds=False))
    edges = _edges(shape)
    if edges and len(edges) < 1500:
        ax.add_collection3d(Line3DCollection(edges, colors="#2b3140", linewidths=0.5, alpha=0.8))
    lo = tris.reshape(-1, 3).min(axis=0)
    hi = tris.reshape(-1, 3).max(axis=0)
    span = np.maximum(hi - lo, 1e-6)
    ax.set_xlim(lo[0], hi[0])
    ax.set_ylim(lo[1], hi[1])
    ax.set_zlim(lo[2], hi[2])
    ax.set_box_aspect(tuple(span), zoom=1.0)
    ax.view_init(elev=32, azim=-58)
    ax.set_axis_off()
    ax.set_position((-0.03, -0.15, 1.06, 1.3))
    return _png(fig)


def _loop_pts(loop: Loop) -> np.ndarray:
    pts: list[tuple[float, float]] = []
    for s in loop.segments:
        if isinstance(s, ArcSegment):
            ca = math.atan2(s.a[1] - s.center[1], s.a[0] - s.center[0])
            cb = math.atan2(s.b[1] - s.center[1], s.b[0] - s.center[0])
            sweep = (cb - ca) % (2 * math.pi) if s.ccw else -((ca - cb) % (2 * math.pi))
            r = math.hypot(s.a[0] - s.center[0], s.a[1] - s.center[1])
            n = max(3, int(abs(sweep) / (math.pi / 36)))
            for i in range(n):
                t = ca + sweep * i / n
                pts.append((s.center[0] + r * math.cos(t), s.center[1] + r * math.sin(t)))
        else:
            pts.append(s.a)
    return np.array(pts)


def _circle_pts(c: tuple[float, float], d: float) -> np.ndarray:
    t = np.linspace(0, 2 * math.pi, 73)[:-1]
    return np.c_[c[0] + d / 2 * np.cos(t), c[1] + d / 2 * np.sin(t)]


def _poly_patch(poly, color, ec=EDGE, lw=0.6, z=2):
    verts: list[tuple[float, float]] = []
    codes: list[int] = []
    for ring in [poly.exterior, *poly.interiors]:
        c = list(ring.coords)
        verts += c
        codes += [MPath.MOVETO] + [MPath.LINETO] * (len(c) - 2) + [MPath.CLOSEPOLY]
    return PathPatch(MPath(verts, codes), facecolor=color, edgecolor=ec, linewidth=lw, zorder=z)


def render_top_plate(pr) -> str:
    from shapely.geometry import Polygon

    from .features import polys

    plate = pr.plate
    levels = pr.sliced.levels
    mats = pr.sliced.materials
    t = plate.thickness
    fig = plt.figure(figsize=(W, H), facecolor=BG)
    ax = fig.add_axes((0.04, 0.1, 0.92, 0.84), facecolor=BG)
    cmap = plt.get_cmap("YlGnBu_r")
    seen = None
    for j, m in enumerate(mats):
        region = m if seen is None else m.difference(seen)
        seen = m if seen is None else seen.union(m)
        frac = levels[j] / t if t else 0
        color = cmap(0.15 + 0.55 * min(1, frac)) if j else (0.78, 0.81, 0.85)
        for p in polys(region):
            if p.area > 1e-6:
                ax.add_patch(_poly_patch(p, color, z=2 + j))
    # strokes for every boundary
    for c in plate.features.cutouts:
        ax.add_patch(PathPatch(MPath(np.vstack([_loop_pts(c.loop), _loop_pts(c.loop)[:1]])), facecolor="none", edgecolor="#7ee0a8", linewidth=0.9, zorder=20))
    for h in plate.features.holes:
        pts = _circle_pts(h.center, h.diameter)
        ax.add_patch(PathPatch(MPath(np.vstack([pts, pts[:1]])), facecolor="none", edgecolor="#7ee0a8" if h.through else "#f0b46a", linewidth=0.9, zorder=20))
    for pk in plate.features.pockets:
        pts = _loop_pts(pk.boundary)
        ax.add_patch(PathPatch(MPath(np.vstack([pts, pts[:1]])), facecolor="none", edgecolor="#f0b46a", linewidth=0.9, zorder=20))
    pts = _loop_pts(plate.outline)
    ax.add_patch(PathPatch(MPath(np.vstack([pts, pts[:1]])), facecolor="none", edgecolor="#e6edf3", linewidth=1.2, zorder=21))
    bx0, by0, bx1, by1 = plate.outline.bbox
    mx = max(bx1 - bx0, by1 - by0) * 0.04
    ax.set_xlim(bx0 - mx, bx1 + mx)
    ax.set_ylim(by0 - mx, by1 + mx)
    ax.set_aspect("equal")
    ax.axis("off")
    fig.text(0.04, 0.03, f"top view  {bx1 - bx0:.3f} x {by1 - by0:.3f} in, {t:g} in thick  |  {len(plate.features.holes)} holes, {len(plate.features.cutouts)} cutouts, {len(plate.features.pockets)} pockets", color="#9aa4b2", fontsize=9)
    for i, d in enumerate(sorted({p.depth for p in plate.features.pockets})):
        fig.text(0.72 + 0.0, 0.03 + 0.0, "", color="#9aa4b2")
    if plate.features.pockets:
        ds = ", ".join(f"{d:g}" for d in sorted({p.depth for p in plate.features.pockets}))
        fig.text(0.72, 0.03, f"pocket depths: {ds} in", color="#f0b46a", fontsize=9)
    return _png(fig)


def render_top_tube(tr) -> str:
    tube = tr.tube
    fig = plt.figure(figsize=(W, H), facecolor=BG)
    ax = fig.add_axes((0.04, 0.1, 0.92, 0.84), facecolor=BG)
    order = ["top", "front", "bottom", "back"]
    widths = {"top": tube.width, "bottom": tube.width, "front": tube.height, "back": tube.height}
    by = {f.face: f for f in tube.faces}
    y = 0.0
    gap = 0.3
    for name in reversed(order):
        w = widths[name]
        ax.add_patch(plt.Rectangle((0, y), tube.length, w, facecolor=(0.78, 0.81, 0.85), edgecolor="#e6edf3", linewidth=1.0, zorder=2))
        f = by.get(name)
        if f is not None:
            for h in f.features.holes:
                pts = _circle_pts((h.center[0], h.center[1] + y), h.diameter)
                ax.add_patch(plt.Polygon(pts, facecolor=BG, edgecolor="#7ee0a8", linewidth=0.8, zorder=3))
            for c in f.features.cutouts:
                pts = _loop_pts(c.loop) + np.array([0, y])
                ax.add_patch(plt.Polygon(pts, facecolor=BG, edgecolor="#7ee0a8", linewidth=0.8, zorder=3))
        ax.text(-0.1, y + w / 2, name, color="#9aa4b2", fontsize=8, ha="right", va="center")
        y += w + gap
    ax.set_xlim(-1.2, tube.length + 0.3)
    ax.set_ylim(-0.2, y)
    ax.set_aspect("equal")
    ax.axis("off")
    fig.text(0.04, 0.03, f"tube {tube.width:g} x {tube.height:g} x {tube.wall:g} wall, {tube.length:.3f} in long  |  faces unrolled, outside view", color="#9aa4b2", fontsize=9)
    return _png(fig)


def render_outcome(out) -> Renders:
    iso = top = None
    shape = out.plate.final_shape if out.plate is not None else (out.tube.shape if out.tube is not None else out.shape)
    try:
        iso = render_iso(shape)
    except Exception as e:  # keep going: the other image and the report are still useful
        print(f"iso render failed: {e!r}", file=sys.stderr)
    try:
        if out.plate is not None:
            top = render_top_plate(out.plate)
        elif out.tube is not None:
            top = render_top_tube(out.tube)
    except Exception as e:
        print(f"top render failed: {e!r}", file=sys.stderr)
    return Renders(iso=iso, top=top)
