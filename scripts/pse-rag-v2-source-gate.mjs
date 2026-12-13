// Pure P0.3 post-provenance gate: no network, credentials or WordPress writes.
export function evaluateP03Proof(proof) {
  const authenticatedPostReadback = Number(proof?.id) === 77294
    && Number(proof?.editorPostId) === 77294;
  const statusVerified = authenticatedPostReadback && proof?.status === "publish";
  const languageVerified = Array.isArray(proof?.languages)
    && proof.languages.length === 1 && proof.languages[0] === "vi";
  const pdfLinkVerified = proof?.editorSourceAvailable === true
    && Array.isArray(proof?.pdfPaths)
    && proof.pdfPaths.some(path =>
      typeof path === "string"
      && /^\/wp-content\/uploads\/[a-z0-9/_-]+\.pdf$/i.test(path)
      && path.endsWith("/pse-legacy-a76dc497f143887c.pdf"));
  return {
    authenticatedPostReadback, statusVerified, languageVerified, pdfLinkVerified,
    provenancePass: statusVerified && languageVerified && pdfLinkVerified,
    // Source provenance alone never authorizes a production deployment.
    releaseApproved: false
  };
}
