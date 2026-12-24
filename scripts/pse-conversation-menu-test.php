<?php
define('ABSPATH', __DIR__.'/');
function is_admin(){return true;}
function plugin_dir_path($f){return dirname($f).'/';}
$GLOBALS['hooks']=[];$GLOBALS['menus']=[];$GLOBALS['allowed']=true;
function add_action($hook,$cb,$priority=10,$accepted_args=1){$GLOBALS['hooks'][$hook][$priority][]=$cb;}
function add_filter(...$args){}
function current_user_can($cap){return $cap==='manage_options' && $GLOBALS['allowed'];}
function add_management_page(...$args){$GLOBALS['menus'][]=['tools.php',...$args];}
function add_submenu_page(...$args){$GLOBALS['menus'][]=$args;}
function wp_unslash($x){return stripslashes($x);}
function sanitize_text_field($x){return trim(strip_tags($x));}
function admin_url($path=''){return 'https://admin.pse.vn/wp-admin/'.$path;}
function add_query_arg($a,$base){return $base.'?'.http_build_query($a);}
class Redirected extends Exception {}
function wp_safe_redirect($u){throw new Redirected($u);}
function ck($v,$m){if(!$v){fwrite(STDERR,"FAIL: ".$m."\n");exit(1);}}
function run_hook($name){$list=$GLOBALS['hooks'][$name]??[];ksort($list);foreach($list as $callbacks)foreach($callbacks as $cb)$cb();}
require $argv[1].'/wp-content/mu-plugins/esc-agent.php';
run_hook('admin_menu');
ck(count($GLOBALS['menus'])===1,'single conversations menu');
$m=$GLOBALS['menus'][0];
ck($m===['esc-ai-admin-agent','Hội thoại AI PSE','Hội thoại AI PSE','manage_options','pse-agent-conversations','esc_agent_admin_conversations'],'ESC AI parent, identical capability and render');
ck(isset($GLOBALS['hooks']['admin_menu'][20]),'submenu added after parent');
ck(isset($GLOBALS['hooks']['admin_menu'][1]),'legacy redirect registered before WordPress page validation');
$GLOBALS['pagenow']='tools.php';$_SERVER['REQUEST_METHOD']='GET';
$_GET=['page'=>'pse-agent-conversations','session'=>'12345678-1234-4123-8123-123456789012','show_hidden'=>'1','turn_page'=>'2','redirect_to'=>'https://example.test','paged'=>['malformed']];
try{run_hook('admin_menu');ck(false,'legacy redirect missing');}catch(Redirected $e){$u=parse_url($e->getMessage());parse_str($u['query'],$q);ck($u['host']==='admin.pse.vn' && $u['path']==='/wp-admin/admin.php','canonical URL');ck($q===['page'=>'pse-agent-conversations','session'=>'12345678-1234-4123-8123-123456789012','show_hidden'=>'1','turn_page'=>'2'],'preserve supported filters only');}
$GLOBALS['allowed']=false;run_hook('admin_menu');
$GLOBALS['allowed']=true;$GLOBALS['pagenow']='admin.php';run_hook('admin_menu');
$GLOBALS['pagenow']='tools.php';$_SERVER['REQUEST_METHOD']='POST';run_hook('admin_menu');
$_SERVER['REQUEST_METHOD']='GET';$_GET=['page'=>'other'];run_hook('admin_menu');
echo "PSE_CONVERSATION_MENU_UNIT=PASS\n";
