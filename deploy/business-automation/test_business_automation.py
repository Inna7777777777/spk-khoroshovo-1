import csv,json,subprocess,sys,tempfile,unittest
from pathlib import Path
SCRIPT=Path(__file__).with_name("spk_automation.py")
class PreviewTests(unittest.TestCase):
 def csv(self,d,n,h,rows):
  p=d/n
  with p.open("w",newline="") as f:
   w=csv.writer(f);w.writerow(h);w.writerows(rows)
  return p
 def runcli(self,*args):return subprocess.run([sys.executable,str(SCRIPT),*map(str,args)],check=True,capture_output=True,text=True).stdout
 def test_accruals_decimal_and_inactive_filter(self):
  with tempfile.TemporaryDirectory() as td:
   d=Path(td);m=self.csv(d,"m.csv",["account_id","status"],[["A","active"],["B","inactive"]]);r=self.csv(d,"r.csv",["rate_id","amount","effective_from","effective_to"],[["R","100.005","2026-01-01",""]])
   data=json.loads(self.runcli("accruals","--members",m,"--rates",r,"--period","2026-12"));self.assertEqual(data["total_preview"],"100.01");self.assertEqual(data["count"],1)
 def test_reconcile_exact_reference_and_duplicates(self):
  with tempfile.TemporaryDirectory() as td:
   d=Path(td);b=self.csv(d,"b.csv",["transaction_id","date","amount","payment_reference"],[["T","2026-12-01","10","R"],["T","2026-12-01","10","R"],["U","2026-12-02","10",""]]);a=self.csv(d,"a.csv",["account_id","payment_reference"],[["A","R"]])
   data=json.loads(self.runcli("reconcile","--bank",b,"--accounts",a));self.assertEqual(len(data["matched"]),1);self.assertEqual(data["duplicates"],["T"]);self.assertEqual(len(data["unmatched"]),1)
 def test_no_default_file_write(self):
  with tempfile.TemporaryDirectory() as td:
   d=Path(td);m=self.csv(d,"m.csv",["account_id","status"],[["A","active"]]);r=self.csv(d,"r.csv",["rate_id","amount","effective_from","effective_to"],[["R","10","2026-01-01",""]])
   self.runcli("accruals","--members",m,"--rates",r,"--period","2026-12");self.assertEqual(list(d.glob("*.json")),[])
if __name__=="__main__":unittest.main()
