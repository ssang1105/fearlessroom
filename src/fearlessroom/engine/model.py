"""Small, dependency-free (numpy only) estimators: conditional logit for draft slots and an
L2 logistic regression for win probability. Both fit with Newton steps."""

from __future__ import annotations

import numpy as np


def fit_conditional_logit(
    X: np.ndarray,
    mask: np.ndarray,
    y: np.ndarray,
    l2: float = 1.0,
    iters: int = 25,
    w0: np.ndarray | None = None,
) -> np.ndarray:
    """X: (S, F, C) features, mask: (S, C) availability, y: (S,) index of the chosen champion.
    Maximizes sum_s log softmax(w . X_s)[y_s] over available champions."""
    S, F, _ = X.shape
    w = np.zeros(F) if w0 is None else w0.astype(float).copy()
    rows = np.arange(S)
    x_true = X[rows, :, y].astype(float)  # (S, F)
    for _ in range(iters):
        p = _softmax(np.einsum("f,sfc->sc", w, X), mask)  # (S, C)
        ex = np.einsum("sc,sfc->sf", p, X)  # E[x]
        grad = (x_true - ex).sum(axis=0) - l2 * w
        exx = np.einsum("sc,sfc,sgc->fg", p, X, X, optimize=True)
        hess = -(exx - ex.T @ ex) - l2 * np.eye(F)
        step = np.linalg.solve(hess, grad)
        w = w - step
        if np.abs(step).max() < 1e-6:
            break
    return w


def scores(w: np.ndarray, X: np.ndarray) -> np.ndarray:
    return np.einsum("f,...fc->...c", w, X)


def _softmax(z: np.ndarray, mask: np.ndarray) -> np.ndarray:
    z = np.where(mask, z, -np.inf)
    z = z - z.max(axis=-1, keepdims=True)
    e = np.exp(z)
    return e / e.sum(axis=-1, keepdims=True)


def fit_logistic(X: np.ndarray, y: np.ndarray, l2: float = 1.0, iters: int = 50) -> np.ndarray:
    """X: (N, F) including an intercept column; the intercept (column 0) is not penalized."""
    w = np.zeros(X.shape[1])
    reg = np.full(X.shape[1], l2)
    reg[0] = 0.0
    for _ in range(iters):
        p = 1.0 / (1.0 + np.exp(-X @ w))
        grad = X.T @ (y - p) - reg * w
        hess = -(X.T * (p * (1 - p))) @ X - np.diag(reg)
        step = np.linalg.solve(hess, grad)
        w = w - step
        if np.abs(step).max() < 1e-8:
            break
    return w


def predict_logistic(w: np.ndarray, X: np.ndarray) -> np.ndarray:
    return 1.0 / (1.0 + np.exp(-X @ w))
