"""A small LaTeX-math to Typst-math converter for the common cases (fractions, roots, sums, scripts, Greek).
Anything it cannot handle makes the PDF renderer fall back to showing the LaTeX source."""

from __future__ import annotations

import re

SYMBOLS = {
    "rightarrow": "->",
    "to": "->",
    "leftarrow": "<-",
    "leftrightarrow": "<->",
    "Rightarrow": "=>",
    "Leftarrow": "<=",
    "implies": "==>",
    "cdot": "dot",
    "times": "times",
    "div": "div",
    "pm": "plus.minus",
    "mp": "minus.plus",
    "leq": "<=",
    "le": "<=",
    "geq": ">=",
    "ge": ">=",
    "neq": "!=",
    "ne": "!=",
    "approx": "approx",
    "equiv": "equiv",
    "infty": "infinity",
    "sum": "sum",
    "prod": "product",
    "int": "integral",
    "partial": "partial",
    "nabla": "nabla",
    "degree": "degree",
    "ldots": "...",
    "cdots": "dots.c",
    "in": "in",
    "subset": "subset",
    "cup": "union",
    "cap": "inter",
    "forall": "forall",
    "exists": "exists",
    "propto": "prop",
    "sim": "tilde.op",
    "angle": "angle",
    "alpha": "alpha",
    "beta": "beta",
    "gamma": "gamma",
    "delta": "delta",
    "epsilon": "epsilon",
    "varepsilon": "epsilon",
    "zeta": "zeta",
    "eta": "eta",
    "theta": "theta",
    "lambda": "lambda",
    "mu": "mu",
    "nu": "nu",
    "xi": "xi",
    "pi": "pi",
    "rho": "rho",
    "sigma": "sigma",
    "tau": "tau",
    "phi": "phi",
    "varphi": "phi",
    "chi": "chi",
    "psi": "psi",
    "omega": "omega",
    "Gamma": "Gamma",
    "Delta": "Delta",
    "Theta": "Theta",
    "Lambda": "Lambda",
    "Pi": "Pi",
    "Sigma": "Sigma",
    "Phi": "Phi",
    "Psi": "Psi",
    "Omega": "Omega",
}
FUNCS = {
    "sin",
    "cos",
    "tan",
    "log",
    "ln",
    "exp",
    "lim",
    "max",
    "min",
    "det",
    "sqrt",
    "sum",
    "integral",
    "infinity",
}
_KNOWN = (
    set(SYMBOLS.values())
    | FUNCS
    | {
        "dot",
        "times",
        "div",
        "approx",
        "equiv",
        "partial",
        "nabla",
        "degree",
        "plus",
        "minus",
        "in",
        "union",
        "inter",
        "forall",
        "exists",
        "prop",
        "angle",
        "product",
        "frac",
    }
)


class LatexError(ValueError):
    pass


def _group(s: str, i: int) -> tuple[str, int]:
    """Contents of the {...} group starting at s[i] and the index after it."""
    if i >= len(s) or s[i] != "{":
        if i < len(s):
            return s[i], i + 1
        raise LatexError("missing argument")
    depth, j = 0, i
    while j < len(s):
        depth += {"{": 1, "}": -1}.get(s[j], 0)
        if depth == 0:
            return s[i + 1 : j], j + 1
        j += 1
    raise LatexError("unbalanced braces")


def convert(latex: str) -> str:
    s = latex.strip()
    out: list[str] = []
    i = 0
    while i < len(s):
        ch = s[i]
        if ch == "\\":
            m = re.match(r"\\([A-Za-z]+|.)", s[i:])
            if not m:
                raise LatexError("dangling backslash")
            cmd = m.group(1)
            i += len(m.group(0))
            if cmd == "frac" or cmd == "dfrac":
                a, i = _group(s, _skip(s, i))
                b, i = _group(s, _skip(s, i))
                out.append(f"({convert(a)})/({convert(b)})")
            elif cmd == "sqrt":
                if i < len(s) and s[i] == "[":
                    end = s.index("]", i)
                    n = s[i + 1 : end]
                    i = end + 1
                    a, i = _group(s, _skip(s, i))
                    out.append(f"root({convert(n)}, {convert(a)})")
                else:
                    a, i = _group(s, _skip(s, i))
                    out.append(f"sqrt({convert(a)})")
            elif cmd in ("text", "mathrm", "textbf", "mathbf", "operatorname"):
                a, i = _group(s, _skip(s, i))
                out.append('"' + a.replace('"', "") + '"')
            elif cmd in ("left", "right", "big", "Big", "bigg"):
                continue
            elif cmd in ("quad", "qquad", ","):
                out.append(" ")
            elif cmd in ("{", "}", "%", "&", "_", "#", "$"):
                out.append(cmd)
            elif cmd in SYMBOLS:
                out.append(" " + SYMBOLS[cmd] + " ")
            elif cmd in ("sin", "cos", "tan", "log", "ln", "exp", "lim", "max", "min", "det"):
                out.append(" " + cmd + " ")
            else:
                raise LatexError(f"unsupported command \\{cmd}")
        elif ch in "^_":
            a, i = _group(s, i + 1)
            inner = convert(a)
            out.append(
                f"{ch}({inner})" if len(inner.strip()) > 1 else f"{ch}{inner.strip() or '()'}"
            )
        elif ch == "{":
            a, i = _group(s, i)
            out.append(f"({convert(a)})")
        elif ch == "}":
            raise LatexError("unbalanced braces")
        else:
            out.append(ch)
            i += 1
    return _quote_words("".join(out))


def _skip(s: str, i: int) -> int:
    while i < len(s) and s[i] == " ":
        i += 1
    return i


def _quote_words(expr: str) -> str:
    """Multi-letter words are variables products in LaTeX (CO), but identifiers in Typst: space them out."""
    parts = re.split(r'("[^"]*")', expr)
    done = []
    for p in parts:
        if p.startswith('"'):
            done.append(p)
            continue

        def fix(m: re.Match[str]) -> str:
            w = m.group(0)
            return w if w in _KNOWN or len(w) == 1 else " ".join(w)

        done.append(
            re.sub(
                r"[A-Za-z][A-Za-z.]*", lambda m: fix(m) if "." not in m.group(0) else m.group(0), p
            )
        )
    return re.sub(r" {2,}", " ", "".join(done)).strip()
