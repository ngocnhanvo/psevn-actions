<?php
/**
 * Read-only runner-only production-copy BM25 measurement.
 * Only aggregate timings/counts; never serialize index records or search hits.
 */
declare(strict_types=1);
$sourceFile = getenv('RG2_BENCH_RAG_SOURCE_FILE');
$sourceFile = is_string($sourceFile) && $sourceFile !== ''
    ? $sourceFile
    : __DIR__ . '/../source-php/wp-content/mu-plugins/esc-agent/src/Core/RagIndex.php';
$approved = [
    realpath(__DIR__ . '/../source-php/wp-content/mu-plugins/esc-agent/src/Core/RagIndex.php'),
    realpath(__DIR__ . '/../source-php-before/wp-content/mu-plugins/esc-agent/src/Core/RagIndex.php'),
];
if (!in_array(realpath($sourceFile), $approved, true)
    || !is_file($sourceFile)) {
    throw new RuntimeException('Unapproved runner-only RagIndex source');
}
require_once $sourceFile;
use EscAgent\Core\RagIndex;
if ($argc !== 2) { throw new RuntimeException('One trusted temp index root required'); }
$root = (string)$argv[1];
$ready = json_decode((string)file_get_contents($root . '/ready.json'), true, 512, JSON_THROW_ON_ERROR);
$generation = $ready['generation'] ?? null;
if (!is_string($generation) || !preg_match('/^[0-9]{14}-[a-f0-9]{12}$/D', $generation)) {
    throw new RuntimeException('Active generation ID missing or invalid');
}
$gzPath = $root . '/generations/' . $generation . '/search-vi.json.gz';
if (!is_file($gzPath) || filesize($gzPath) > 25 * 1024 * 1024) {
    throw new RuntimeException('Active compressed index exceeds source search guard');
}
$compressed = file_get_contents($gzPath);
if (!is_string($compressed)) { throw new RuntimeException('Cannot load index'); }
$json = gzdecode($compressed);
unset($compressed);
if (!is_string($json)) { throw new RuntimeException('Corrupt compressed index'); }
$index = json_decode($json, true, 512, JSON_THROW_ON_ERROR);
unset($json);
if (!is_array($index) || ($index['locale'] ?? '') !== 'vi'
    || count($index['chunks'] ?? []) < 500) {
    throw new RuntimeException('Invalid or unrealistically small production index');
}
$chunks = count($index['chunks']);
$questions = [
  'Thông tin công bố cổ đông PSE',
  'Báo cáo tài chính quý ba năm 2026',
  'Lợi nhuận trước thuế chín tháng năm 2025',
  'Địa chỉ liên hệ Công ty PSE',
  'Sản phẩm phân bón Phú Mỹ',
  'Nghị quyết Hội đồng quản trị',
  'Thông tin mới nhất dành cho cổ đông',
  'Phân bón NPK và hướng dẫn sử dụng',
  'Báo cáo quản trị sáu tháng',
  'Lịch sử thành lập công ty',
  'Kết quả kinh doanh doanh thu',
  'Chính sách phân phối sản phẩm',
];
function medianPercentile(array $values, float $p): float {
    sort($values, SORT_NUMERIC);
    $n = count($values);
    if ($n < 1) { throw new RuntimeException('No samples'); }
    $offset = (int)ceil($p * $n) - 1;
    return round((float)$values[max(0, min($n-1,$offset))], 3);
}
$algorithm = [];
$published = [];
$nonempty = 0;
foreach ($questions as $question) {
    $start = hrtime(true);
    $hits = RagIndex::searchIndex($index, $question, 'vi', 4);
    $algorithm[] = (hrtime(true) - $start) / 1000000;
    if ($hits) { $nonempty++; }
}
if ($nonempty < 8) { throw new RuntimeException('Unexpected low source search coverage'); }
// Capture a bounded corpus sample before releasing the full decoded index.
// Do not retain two PHP copies of the real 8k-chunk index in one process:
 // the actual per-request search starts with an empty runtime heap.
// Representative reconstructed chunk compile, NOT production WordPress rebuild.
// Measures the actual RagIndex::compile implementation on real source chunks.
$sample = [];
$i = 0;
foreach ($index['chunks'] as $chunk) {
    if (!is_array($chunk) || !is_string($chunk['text'] ?? null)
        || !is_string($chunk['title'] ?? null)
        || !is_string($chunk['url'] ?? null)) { continue; }
    $sample[] = [
        'id' => 'runner-sample-' . $i,
        'title' => $chunk['title'],
        'content' => $chunk['text'],
        'url' => $chunk['url'],
        'lang' => 'vi',
        'type' => $chunk['type'] ?? 'post',
    ];
    $i++;
    if ($i >= 256) { break; }
}
if (count($sample) < 256) { throw new RuntimeException('Index lacks sample for build microbenchmark'); }
unset($index, $hits);
gc_collect_cycles();
for ($rep=0; $rep<2; $rep++) {
    foreach ($questions as $question) {
        $start = hrtime(true);
        $hits = RagIndex::searchPublished($root, $question, 'vi', 4);
        $published[] = (hrtime(true) - $start) / 1000000;
        if (!is_array($hits)) { throw new RuntimeException('Invalid live index search result'); }
    }
}
$peak = memory_get_peak_usage(true);
$declaredLimit = trim((string)ini_get('memory_limit'));
if ($declaredLimit !== '256M' && $declaredLimit !== '256m') {
    throw new RuntimeException('Expected 256MiB PHP memory limit');
}
$limitMib = 256;
if ($limitMib !== 256 || $peak > 256*1024*1024) {
    throw new RuntimeException('PHP memory guard exceeded');
}
$build = [];
foreach ([8,64,256] as $n) {
    $start = hrtime(true);
    $compiled = RagIndex::compile(array_slice($sample, 0, $n), 'vi');
    $ms = (hrtime(true) - $start) / 1000000;
    $build[$n] = [
        'ms' => round($ms,3),
        'chunks' => count($compiled['chunks'] ?? []),
    ];
    unset($compiled);
}
$peak = memory_get_peak_usage(true);
if ($peak > 256*1024*1024) { throw new RuntimeException('Build sample exceeded PHP memory guard'); }
echo 'RG2_046_RUNNER_COPY_PROBE=' . json_encode([
    'index_chunks' => $chunks,
    'source_search_samples' => count($published),
    'algorithm_p50_ms' => medianPercentile($algorithm,.50),
    'algorithm_p95_ms' => medianPercentile($algorithm,.95),
    'load_plus_search_p50_ms' => medianPercentile($published,.50),
    'load_plus_search_p95_ms' => medianPercentile($published,.95),
    'nonempty_synthetic_queries' => $nonempty,
    'peak_real_mib' => round($peak/1024/1024,1),
    'php_memory_limit_mib' => $limitMib,
    'reconstructed_chunk_compile_microbench' => $build,
    'not_production_php_fpm_latency' => true,
    'not_full_wordpress_build_time' => true,
], JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR) . "\n";
echo "RG2_046_PRIVATE_BENCHMARK=PASS no_source_content_logged=1 no_live_cms_write=1\n";
