"""Exploratory mask-proxy comparison only. This is not a clinical angle correction."""
import numpy as np


def split_rows(g):
    # At least two foreground fragments each spanning 12% of one wrist width.
    runs = np.diff(np.pad(g.astype(np.int16), ((0,0),(1,1))),axis=1)
    row, start = np.where(runs==1)
    end = np.where(runs==-1)[1]
    count = np.bincount(row, weights=(end-start)>=12, minlength=g.shape[0])
    return int((count>=2).sum())


def hypotheses(scores, valid, votes, old):
    # Identify a discontinuity when changing from the full to the core mask.
    # No sample IDs, references, fitted errors or threshold selection at inference.
    fragments = np.array([split_rows(g) for g in ((scores>.8)&valid)])[:,None]
    core = votes[:,6:8]
    change = core.mean(1,keepdims=True)-old
    agrees = (np.ptp(core,axis=1,keepdims=True)<3)&(abs(votes[:,3:4]-old)<3)
    stable_split = agrees & (fragments >= 9)
    for gap in (9,12):
        gate = stable_split & (abs(change)>gap)
        yield gap, np.where(gate,old+.85*change,old), gate,fragments
