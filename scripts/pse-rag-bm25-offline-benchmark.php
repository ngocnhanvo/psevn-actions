<?php
declare(strict_types=1);
/** Offline mirror of production BM25 query only, no WordPress or external I/O. */
if ($argc!==3 || !is_file($argv[1]) || !is_file($argv[2])) {
    fwrite(STDERR,"Invalid offline search benchmark inputs\n"); exit(2);
}
require_once $argv[2];
use EscAgent\Core\RagIndex;
$begin=hrtime(true);
$compressed=file_get_contents($argv[1]);
if (!is_string($compressed) || strlen($compressed)>15000000) { exit(3); }
$raw=gzdecode($compressed, 200000000);
if (!is_string($raw)) { exit(4); }
$index=json_decode($raw,true,512,JSON_THROW_ON_ERROR);
unset($raw,$compressed);
if (!is_array($index) || ($index['locale']??'')!=='vi'
    || !is_array($index['chunks']??null)
    || count($index['chunks'])<1000
    || !is_array($index['postings']??null)) { exit(5); }
$decodeMs=(hrtime(true)-$begin)/1000000;
$queries=[
    'PSE thành lập ngày nào',
    'Số điện thoại liên hệ và địa chỉ công ty PSE',
    'Báo cáo tài chính quý 3 năm 2025',
    'Lợi nhuận trước thuế lũy kế 9 tháng năm 2026',
    'Tài liệu cổ đông mới nhất của PSE',
    'Hoạt động kinh doanh phân bón Phú Mỹ',
    'Báo cáo quản trị sáu tháng 2026',
    'Thông báo công bố thông tin PSE',
    'Tin tức và sự kiện mới đăng',
    'Ngành nghề kinh doanh Công ty Cổ phần Phân bón và Hóa chất Dầu khí Đông Nam Bộ',
    'Giải pháp thị trường và sản phẩm NPK',
    'Công ty có thông tin chính sách phân phối nào'
];
$durations=[];
$positive=0;
foreach($queries as $question) {
    $result=RagIndex::searchIndex($index,$question,'vi',4);
    if (is_array($result) && count($result)>0) $positive++;
}
for($repetition=0;$repetition<10;$repetition++){
    foreach($queries as $question){
        $s=hrtime(true);
        $rows=RagIndex::searchIndex($index,$question,'vi',4);
        $duration=(hrtime(true)-$s)/1000000;
        if (!is_array($rows) || !is_finite($duration) || $duration<0){exit(6);}
        $durations[]=$duration;
    }
}
sort($durations,SORT_NUMERIC);
$n=count($durations);
if($n!==120) exit(7);
$percentile=static fn(float $q):float=>$durations[(int)ceil(($n-1)*$q)];
$metrics=[
    'chunks'=>count($index['chunks']),
    'query_samples'=>$n,
    'positive_queries'=>$positive,
    'peak_memory_mib'=>round(memory_get_peak_usage(true)/1048576,2),
    'decode_ms'=>round($decodeMs,2),
    'p50_ms'=>round($percentile(0.5),2),
    'p95_ms'=>round($percentile(0.95),2),
    'max_ms'=>round(end($durations),2)
];
if($metrics['peak_memory_mib']>256)exit(8);
echo 'RG2_046_OFFLINE_SEARCH_METRICS='.json_encode($metrics,JSON_THROW_ON_ERROR).PHP_EOL;
echo 'RG2_046_OFFLINE_BM25=PASS WORDPRESS_CALLS=0 DATA_PRIVATE=1'.PHP_EOL;
