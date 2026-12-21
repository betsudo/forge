#!/usr/bin/env python3
"""Execute the additive migration against actual previous usage-view SQL."""
import json
from pathlib import Path
import sqlite3
import unittest

ROOT=Path(__file__).resolve().parents[1]
SCHEMA=(ROOT/'integration/cloudflare/schema.sql').read_text()
MIGRATION=(ROOT/'integration/cloudflare/migrations/0001_large_publications.sql').read_text()
OLD_QUOTA=(ROOT/'integration/cloudflare/quota-schema.sql').read_text()


class MigrationTests(unittest.TestCase):
 def setUp(self):
  self.db=sqlite3.connect(':memory:');self.db.executescript(SCHEMA);self.db.execute('DROP VIEW storage_usage');self.db.executescript(OLD_QUOTA)
  self.db.execute("INSERT INTO accounts VALUES('1','Fixture',1)")
  self.metadata=json.dumps({'files':[{'path':'keys/large.prover','bytes':394373597}]+[{'path':'keys/extra'+str(i),'bytes':1} for i in range(268)]})
  self.db.execute('INSERT INTO contract_publications VALUES(?,?,?,?,?,?,?,?,?,?,?,?)',('a'*64,'1','contract','1.0.0','3.1',self.metadata,'original signature','original verification','published',66,1,1));self.db.commit()
 def tearDown(self):self.db.close()
 def rows(self):return self.db.execute('SELECT * FROM contract_publications').fetchall()
 def test_historical_large_inventory_becomes_accountable_without_changing_bytes(self):
  before=self.rows();self.assertIsNone(self.db.execute('SELECT bytes FROM storage_usage').fetchone()[0])
  self.db.executescript('BEGIN;\n'+MIGRATION+'\nCOMMIT;')
  self.assertEqual(self.db.execute('SELECT bytes FROM storage_usage').fetchone()[0],394373597+268);self.assertEqual(self.rows(),before)
  self.db.execute("INSERT INTO contract_upload_sessions VALUES(?,?,?,?,?,?,?,?,?,?,?,?)",('b'*32,'a'*64,'1','keys/large.prover','c'*64,394373597,'owned-stage','opaque-upload','open',1,1,1));self.db.execute('INSERT INTO contract_upload_parts VALUES(?,?,?,?,NULL)',('b'*32,1,'d'*64,8388608));self.db.commit()
  session=self.db.execute('SELECT * FROM contract_upload_sessions').fetchall();parts=self.db.execute('SELECT * FROM contract_upload_parts').fetchall()
  self.db.executescript('BEGIN;\n'+MIGRATION+'\nCOMMIT;')
  self.assertEqual(self.rows(),before);self.assertEqual(self.db.execute('SELECT * FROM contract_upload_sessions').fetchall(),session);self.assertEqual(self.db.execute('SELECT * FROM contract_upload_parts').fetchall(),parts)
 def test_failed_transaction_preserves_previous_view_and_data(self):
  old=self.db.execute("SELECT sql FROM sqlite_master WHERE name='storage_usage'").fetchone()[0];before=self.rows()
  with self.assertRaises(sqlite3.Error):self.db.executescript('BEGIN;\n'+MIGRATION+'\nSELECT definitely_missing_column;\nCOMMIT;')
  self.db.rollback();self.assertEqual(self.db.execute("SELECT sql FROM sqlite_master WHERE name='storage_usage'").fetchone()[0],old);self.assertEqual(self.rows(),before)
 def test_invalid_or_over_limit_historical_inventory_stays_invalid(self):
  self.db.executescript(MIGRATION)
  for files in [[{'bytes':536870913}],[{'bytes':-1}],[{'bytes':True}],[{'bytes':1}]*1025]:
   self.db.execute('UPDATE contract_publications SET metadata=?',(json.dumps({'files':files}),));self.assertIsNone(self.db.execute('SELECT bytes FROM storage_usage').fetchone()[0])


if __name__=='__main__':unittest.main()
