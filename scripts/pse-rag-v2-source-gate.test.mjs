import test from "node:test";
import assert from "node:assert/strict";
import {evaluateP03Proof} from "./pse-rag-v2-source-gate.mjs";

const valid = {
  id:77294,editorPostId:77294,status:"publish",languages:["vi"],editorSourceAvailable:true,
  pdfPaths:["/wp-content/uploads/2026/10/pse-legacy-a76dc497f143887c.pdf"]
};
test("exact published VI post and linked original PDF passes source provenance only",()=>{
  const gate=evaluateP03Proof(valid);
  assert.equal(gate.provenancePass,true);
  assert.equal(gate.releaseApproved,false);
});
for(const [reason,change] of [
  ["wrong post ID",{id:77295}],
  ["URL is correct but editor belongs to another post",{editorPostId:77295}],
  ["editor identity missing",{editorPostId:null}],
  ["unpublished draft",{status:"draft"}],
  ["private source",{status:"private"}],
  ["EN source",{languages:["en"]}],
  ["ambiguous locales",{languages:["vi","en"]}],
  ["no editor content",{editorSourceAvailable:false}],
  ["no source PDF",{pdfPaths:[]}],
  ["unrelated published PDF",{pdfPaths:["/wp-content/uploads/2026/10/unrelated.pdf"]}],
  ["PDF only in generic WordPress HTML",{editorSourceAvailable:false,pdfPaths:valid.pdfPaths}],
  ["malformed path",{pdfPaths:["//external.test/wp-content/uploads/2026/10/pse-legacy-a76dc497f143887c.pdf"]}],
]) {
  test("fail closed: "+reason,()=>{
    assert.equal(evaluateP03Proof({...valid,...change}).provenancePass,false);
  });
}
