#!/usr/bin/env python3
"""Read-only SPK business workflow previews. Python 3.11+, standard library only."""
import argparse, csv, json, os, sys
from collections import defaultdict
from datetime import date
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from pathlib import Path
CENT=Decimal("0.01")

def read(path, fields):
    with open(path, newline="", encoding="utf-8-sig") as f:
        r=csv.DictReader(f)
        missing=set(fields)-set(r.fieldnames or [])
        if missing: raise ValueError(f"{path}: missing columns {sorted(missing)}")
        return [{k:(v or "").strip() for k,v in x.items()} for x in r]
def amount(s):
    try: v=Decimal(s.replace(",","."))
    except (InvalidOperation,AttributeError): raise ValueError(f"invalid amount: {s!r}")
    if not v.is_finite(): raise ValueError("amount must be finite")
    return v.quantize(CENT,rounding=ROUND_HALF_UP)
def emit(data,path):
    rendered=json.dumps(data,ensure_ascii=False,indent=2,default=str)+"\n"
    if path:
        p=Path(path); p.parent.mkdir(parents=True,exist_ok=True,mode=0o700)
        fd=os.open(p,os.O_WRONLY|os.O_CREAT|os.O_TRUNC,0o600)
        with os.fdopen(fd,"w",encoding="utf-8") as f:f.write(rendered)
        print(f"PREVIEW_WRITTEN path={p}")
    else:sys.stdout.write(rendered)
def main():
    p=argparse.ArgumentParser(description="SPK business automation preview (dry-run only)")
    sub=p.add_subparsers(dest="task",required=True)
    x=sub.add_parser("accruals");x.add_argument("--members",required=True);x.add_argument("--rates",required=True);x.add_argument("--period",required=True);x.add_argument("--output")
    x=sub.add_parser("reconcile");x.add_argument("--bank",required=True);x.add_argument("--accounts",required=True);x.add_argument("--output")
    x=sub.add_parser("debts");x.add_argument("--accruals",required=True);x.add_argument("--payments",required=True);x.add_argument("--output")
    x=sub.add_parser("report");x.add_argument("--accruals",required=True);x.add_argument("--payments",required=True);x.add_argument("--output")
    x=sub.add_parser("decisions");x.add_argument("--decisions",required=True);x.add_argument("--as-of",required=True);x.add_argument("--output")
    x=sub.add_parser("reminders");x.add_argument("--items",required=True);x.add_argument("--as-of",required=True);x.add_argument("--output")
    a=p.parse_args()
    if a.task=="accruals":
        if len(a.period)!=7 or a.period[4]!="-":raise ValueError("period must be YYYY-MM")
        members=read(a.members,{"account_id","status"})
        rates=read(a.rates,{"rate_id","amount","effective_from","effective_to"})
        start=a.period+"-01";valid=[r for r in rates if r["effective_from"]<=start and (not r["effective_to"] or r["effective_to"]>=start)]
        if len(valid)!=1:raise ValueError("exactly one approved rate must cover period; overlap/missing rate blocked")
        rate=amount(valid[0]["amount"]);items=[{"account_id":m["account_id"],"period":a.period,"rate_id":valid[0]["rate_id"],"amount":str(rate)} for m in members if m["status"].lower()=="active" and m["account_id"]]
        emit({"mode":"dry-run","task":a.task,"items":items,"count":len(items),"total_preview":str(rate*len(items)),"warning":"no accounting writes"},a.output)
    elif a.task=="reconcile":
        bank=read(a.bank,{"transaction_id","date","amount","payment_reference"});accounts=read(a.accounts,{"account_id","payment_reference"})
        lookup={}
        for r in accounts:
            if r["payment_reference"]:
                if r["payment_reference"] in lookup:raise ValueError("ambiguous account payment_reference")
                lookup[r["payment_reference"]]=r["account_id"]
        seen=set();matched=[];unmatched=[];duplicates=[]
        for r in bank:
            tx=r["transaction_id"]
            if not tx:unmatched.append({"reason":"missing_transaction_id"});continue
            if tx in seen:duplicates.append(tx);continue
            seen.add(tx);account=lookup.get(r["payment_reference"])
            if account:matched.append({"transaction_id":tx,"account_id":account,"date":r["date"],"amount":str(amount(r["amount"]))})
            else:unmatched.append({"transaction_id":tx,"reason":"no_exact_reference_match"})
        emit({"mode":"dry-run","task":a.task,"matched":matched,"unmatched":unmatched,"duplicates":duplicates,"warning":"never matches by amount alone; no bank writes"},a.output)
    elif a.task in ("debts","report"):
        accr=read(a.accruals,{"account_id","period","amount"});pay=read(a.payments,{"account_id","period","amount","transaction_id"})
        if a.task=="report":
            av=sum((amount(r["amount"]) for r in accr),Decimal("0.00"));pv=sum((amount(r["amount"]) for r in pay if r["transaction_id"]),Decimal("0.00"))
            emit({"mode":"dry-run","task":"aggregate-report","accrued":str(av),"paid":str(pv),"balance_preview":str(av-pv),"warning":"aggregate preview only"},a.output)
        else:
            totals=defaultdict(lambda:[Decimal("0.00"),Decimal("0.00")])
            for r in accr:totals[(r["account_id"],r["period"])][0]+=amount(r["amount"])
            for r in pay:
                if r["transaction_id"]:totals[(r["account_id"],r["period"])][1]+=amount(r["amount"])
            items=[{"account_id":k[0],"period":k[1],"accrued":str(v[0]),"paid":str(v[1]),"balance_preview":str(v[0]-v[1])} for k,v in sorted(totals.items())]
            emit({"mode":"dry-run","task":a.task,"items":items,"warning":"no penalties, legal claims or write-back"},a.output)
    elif a.task=="decisions":
        today=date.fromisoformat(a.as_of);rows=read(a.decisions,{"decision_id","protocol_ref","task","responsible","due_date","status","evidence"});items=[]
        for r in rows:
            due=date.fromisoformat(r["due_date"]);closed=r["status"].lower() in {"done","closed","completed"}
            items.append({**r,"control_status":"completed" if closed else "overdue" if due<today else "open"})
        emit({"mode":"dry-run","task":a.task,"as_of":str(today),"items":items,"warning":"does not alter meeting decisions"},a.output)
    else:
        today=date.fromisoformat(a.as_of);rows=read(a.items,{"item_id","kind","description","due_date","recipient_ref","status","lead_days"});items=[]
        for r in rows:
            if r["status"].lower() in {"done","paid","closed","sent"}:continue
            due=date.fromisoformat(r["due_date"]);days=(due-today).days
            if 0<=days<=int(r["lead_days"]):items.append({"item_id":r["item_id"],"kind":r["kind"],"recipient_ref":r["recipient_ref"],"due_date":str(due),"days_remaining":days,"message_preview":r["description"]})
        emit({"mode":"dry-run","task":a.task,"items":items,"warning":"no messages sent"},a.output)
if __name__=="__main__":
    try:main()
    except (ValueError,OSError,KeyError) as e:raise SystemExit(f"INPUT_ERROR: {e}")
