#!/usr/bin/env bash
set -euo pipefail
cd public_html
# This fixture owns all credentials and storage, never accesses production.
cat > wp-config.php <<'PHP'
<?php
define('DB_NAME','escfixture');
define('DB_USER','escfixture');
define('DB_PASSWORD','fixture-only-password');
define('DB_HOST','db:3306');
define('DB_CHARSET','utf8mb4');
define('DB_COLLATE','');
define('AUTH_KEY','esc-fixture-local-auth-key');
define('SECURE_AUTH_KEY','esc-fixture-local-secure-key');
define('LOGGED_IN_KEY','esc-fixture-local-logged-in-key');
define('NONCE_KEY','esc-fixture-local-nonce-key');
define('AUTH_SALT','esc-fixture-local-auth-salt');
define('SECURE_AUTH_SALT','esc-fixture-local-secure-auth-salt');
define('LOGGED_IN_SALT','esc-fixture-local-logged-in-salt');
define('NONCE_SALT','esc-fixture-local-nonce-salt');
define('WP_HOME','http://127.0.0.1:8080');
define('WP_SITEURL','http://127.0.0.1:8080');
define('ESC_VISUAL_BUILDER_ASTRO_URL','http://127.0.0.1:8080');
define('WP_ENVIRONMENT_TYPE','local');
define('WP_HTTP_BLOCK_EXTERNAL',true);
define('DISABLE_WP_CRON',true);
define('WP_DEBUG',false);
define('WP_DEBUG_DISPLAY',false);
define('FS_METHOD','direct');
$table_prefix='escfixture_';
if(!defined('ABSPATH'))define('ABSPATH',__DIR__.'/');
require_once ABSPATH.'wp-settings.php';
PHP

mkdir -p wp-content/themes/pse-fixture
printf '/*\nTheme Name: PSE local QA\nVersion: 1.0\n*/\n' > wp-content/themes/pse-fixture/style.css
printf '<?php echo "PSE local QA";' >wp-content/themes/pse-fixture/index.php
# Limit auto-loaded mu plugins to the files under test. The original source is intact.
mkdir -p /tmp/pse-unused-mu
for f in wp-content/mu-plugins/*.php; do case "$(basename "$f")" in pse-public-chat-settings.php|pse-ai-llm-manager.php|pse-ai-key-vault.php) ;; *) mv "$f" /tmp/pse-unused-mu/ ;; esac; done
cat >fixture-install.php <<'PHP'
<?php
define('WP_INSTALLING',true);
require __DIR__.'/wp-load.php';
require ABSPATH.'wp-admin/includes/upgrade.php';
add_filter('pre_wp_mail',static fn()=>true);
wp_install('PSE local fixture','psefixtureadmin','fixture@example.test',false,'','fixture-admin-only-password');
PHP
php fixture-install.php
cat >fixture-activate.php <<'PHP'
<?php
require __DIR__.'/wp-load.php';
require_once ABSPATH.'wp-admin/includes/plugin.php';
wp_set_current_user(1);switch_theme('pse-fixture');
foreach(['advanced-custom-fields/acf.php'] as $p) {
 $r=activate_plugin($p); if(is_wp_error($r))throw new RuntimeException($r->get_error_message());
}
update_option('permalink_structure','/%postname%/');
require_once ABSPATH.'wp-admin/includes/user.php';
wp_insert_user(['user_login'=>'fixtureauthor','user_pass'=>'fixture-author-only-password','user_email'=>'author@example.test','role'=>'author']);
wp_insert_user(['user_login'=>'fixtureother','user_pass'=>'fixture-other-only-password','user_email'=>'other@example.test','role'=>'author']);
PseAgentLLMProfiles::register('','Public fixture','openai','gpt-4.1-mini','fixture-fake-key-public');
$id=array_key_first(PseAgentLLMProfiles::load()['profiles']);
PseAgentLLMProfiles::saveQueues(['reception'=>[$id],'response'=>[$id],'admin'=>[]]);
PHP
php fixture-activate.php
cat >wp-content/mu-plugins/fixture-only.php <<'PHP'
<?php
require_once __DIR__.'/esc-agent/src/Core/LlmProviderConfig.php';
add_action('acf/init',static function(){
 acf_add_local_field_group(['key'=>'group_pse_fixture','title'=>'Fixture Language','fields'=>[['key'=>'field_pse_fixture_lang','name'=>'product_lang','label'=>'Language','type'=>'select','choices'=>['vi'=>'Vietnamese','en'=>'English','fr'=>'French']]],'location'=>[[['param'=>'post_type','operator'=>'==','value'=>'page']]]]);
});
add_action('admin_menu',static function(){
 add_menu_page('ESC AI','ESC AI','manage_options','esc-ai-admin-agent',static function(){});
 add_submenu_page('esc-ai-admin-agent','Cấu hình AI','Cấu hình AI','manage_options','esc-ai-admin-models','pse_agent_llm_admin_page');
});
add_filter('pre_http_request',static function($pre,$args,$url){if(preg_match('~api\\.(openai|anthropic|groq)\\.com|generativelanguage\\.googleapis\\.com~',$url))throw new RuntimeException('Unexpected LLM in public settings QA'); return new WP_Error('fixture_external_blocked','Local QA outbound disabled');},10,3);
PHP
cat >fixture-media.php <<'PHP'
<?php
require __DIR__.'/wp-load.php';
wp_set_current_user(1);
require_once ABSPATH.'wp-admin/includes/image.php';
$uploaded=wp_upload_bits('fixture-agent-icon.gif',null,base64_decode('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'));
if($uploaded['error'])throw new RuntimeException('Media fixture failed');
$id=wp_insert_attachment(['post_title'=>'PSE fixture icon','post_mime_type'=>'image/gif','post_status'=>'inherit'],$uploaded['file']);
wp_update_attachment_metadata($id,wp_generate_attachment_metadata($id,$uploaded['file']));
if(!$id || !wp_attachment_is_image($id))throw new RuntimeException('Not an image fixture');
PHP
php fixture-media.php
cat >fixture-state.php <<'PHP'
<?php
require __DIR__.'/wp-load.php';
echo wp_json_encode(PseAgentLLMProfiles::load());
PHP
cat >fixture-router.php <<'PHP'
<?php
$path=parse_url($_SERVER['REQUEST_URI'],PHP_URL_PATH);
if($path!=='/' && is_file(__DIR__.$path))return false;
require __DIR__.'/index.php';
PHP
php -S 0.0.0.0:8080 fixture-router.php >/tmp/pse-ai-wp.log 2>&1 &
for i in $(seq 1 30); do curl -fsS http://127.0.0.1:8080/wp-login.php >/dev/null && exit 0; sleep 1; done
tail -100 /tmp/pse-ai-wp.log
exit 1
