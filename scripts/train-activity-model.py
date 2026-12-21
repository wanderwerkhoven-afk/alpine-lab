"""Experimental, session-blocked activity model. Input is local JSON with
windows [{start,end,features,baseline}], pauses [{start,end}].
Do not upload recordings or feature rows. The output contains only coefficients.
Run with scikit-learn and numpy installed; inputs can come from the offline
feature export script. Labels are heuristic references, not human truth.
"""
import argparse,json
from pathlib import Path
import numpy as np
from sklearn.linear_model import LogisticRegression
from sklearn.preprocessing import StandardScaler
from sklearn.metrics import confusion_matrix, balanced_accuracy_score

CLASSES=['ski','lift','still']
FEATURES=['speedMedianMps','speedMadMps','verticalMps','logYawRms','logHorizontalRms','gDeviationP90']
def fit(X,y):
    norm=StandardScaler().fit(X)
    clf=LogisticRegression(C=1.0,max_iter=1000).fit(norm.transform(X),y)
    order=[list(clf.classes_).index(k) for k in CLASSES]
    return norm,clf,order

def candidate(features,scores):
    k=CLASSES[int(np.argmax(scores))]
    speed,_,vertical=features[:3]
    if max(scores)<.8 or (k=='ski' and (speed<1.2 or vertical>.4)) or (k=='lift' and (speed<.8 or vertical<-.4)) or (k=='still' and (speed>.8 or abs(vertical)>.35)):return None
    return k

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('input',nargs='+',type=Path)
    parser.add_argument('--output',type=Path,required=True)
    args=parser.parse_args()
    rows=[]
    for session,path in enumerate(args.input):
        data=json.loads(path.read_text())
        for w in data['windows']:
            if len(w['features'])!=len(FEATURES) or not np.isfinite(w['features']).all():continue
            block=sum(p['end']<=w['start'] for p in data['pauses'])
            rows.append({**w,'group':str(session) if len(args.input)>1 else str(block)})
    X=np.array([r['features'] for r in rows]); y=np.array([r['baseline'] or '' for r in rows]); groups=np.array([r['group'] for r in rows]); valid=np.isin(y,CLASSES)
    actual=[];predicted=[];accepted_actual=[];accepted_predicted=[];folds=[]
    for group in np.unique(groups):
        train=(groups!=group)&valid; test=groups==group
        if set(y[train])!=set(CLASSES):raise ValueError('Each training split must contain all classes')
        ids=np.flatnonzero(test)
        norm,clf,order=fit(X[train],y[train]); scores=clf.predict_proba(norm.transform(X[test]))[:,order]
        raw=np.array(CLASSES)[np.argmax(scores,axis=1)]
        candidates=[candidate(X[i],s) for i,s in zip(ids,scores)]
        accepted=[]
        for j,i in enumerate(ids):
            k=candidates[j]; prev=j>0 and rows[ids[j-1]]['end']==rows[i]['start'] and candidates[j-1]==k
            nxt=j+1<len(ids) and rows[ids[j+1]]['start']==rows[i]['end'] and candidates[j+1]==k
            accepted.append(k if k and (prev or nxt) else None)
        v=valid[test]; accepted=np.array(accepted,dtype=object); use=v&(accepted!=None)
        actual.extend(y[test][v]);predicted.extend(raw[v]);accepted_actual.extend(y[test][use]);accepted_predicted.extend(accepted[use])
        folds.append(dict(group=str(group),n=int(v.sum()),agreement=float(np.mean(y[test][v]==raw[v])),accepted=int(use.sum()),accepted_agreement=float(np.mean(y[test][use]==accepted[use])) if use.any() else None))
    actual=np.array(actual);predicted=np.array(predicted);accepted_actual=np.array(accepted_actual);accepted_predicted=np.array(accepted_predicted)
    print(json.dumps(dict(classes=CLASSES,n=len(actual),rawAgreement=float(np.mean(actual==predicted)),balancedAgreement=float(balanced_accuracy_score(actual,predicted)),confusion=confusion_matrix(actual,predicted,labels=CLASSES).tolist(),accepted=len(accepted_actual),acceptedAgreement=float(np.mean(accepted_actual==accepted_predicted)) if len(accepted_actual) else None,acceptedConfusion=confusion_matrix(accepted_actual,accepted_predicted,labels=CLASSES).tolist(),folds=folds),indent=2))
    norm,clf,order=fit(X[valid],y[valid])
    params=dict(version='activity-logistic-v1',mean=norm.mean_.tolist(),scale=norm.scale_.tolist(),weights=clf.coef_[order].tolist(),bias=clf.intercept_[order].tolist())
    args.output.write_text('// Experimental coefficients learned from heuristic labels; no personal traces.\nexport const ACTIVITY_MODEL='+json.dumps(params,separators=(',',':'))+';\n')

if __name__=='__main__':main()
