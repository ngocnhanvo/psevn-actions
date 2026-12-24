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
for f in wp-content/mu-plugins/*.php; do case "$(basename "$f")" in esc-ai-admin-agent.php|esc-ai-connector.php|esc-ai-oauth.php|pse-ai-admin-runtime.php|pse-ai-llm-manager.php|pse-ai-key-vault.php|esc-multilingual-admin.php) ;; *) mv "$f" /tmp/pse-unused-mu/ ;; esac; done
curl -fsSL --retry 3 https://github.com/WordPress/mcp-adapter/releases/download/v0.7.2/mcp-adapter.zip -o /tmp/pse-mcp.zip
echo 'baab734f26bd347a87947d141bb0728a8594ab7f17af03d2ae2e95e31d828b5b  /tmp/pse-mcp.zip' | sha256sum -c -
unzip -q /tmp/pse-mcp.zip -d wp-content/plugins
test -f wp-content/plugins/mcp-adapter/mcp-adapter.php
composer install --working-dir=wp-content/mu-plugins/esc-ai-oauth --no-dev --prefer-dist --no-interaction --no-progress --classmap-authoritative
python3 wp-content/mu-plugins/esc-ai-oauth/patch-chatgpt-cimd.py wp-content/mu-plugins/esc-ai-oauth/vendor/wp-media/mcp-oauth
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
foreach(['advanced-custom-fields/acf.php','mcp-adapter/mcp-adapter.php'] as $p) {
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
add_action('acf/init',static function(){
 acf_add_local_field_group(['key'=>'group_pse_fixture','title'=>'Fixture Language','fields'=>[['key'=>'field_pse_fixture_lang','name'=>'product_lang','label'=>'Language','type'=>'select','choices'=>['vi'=>'Vietnamese','en'=>'English']]],'location'=>[[['param'=>'post_type','operator'=>'==','value'=>'post']]]]);
});
add_filter('pre_http_request',static function($pre,$args,$url){
 if ($url!=='https://api.openai.com/v1/responses') return $pre;
 if (($args['headers']['Authorization']??'')!=='Bearer fixture-fake-key-admin') throw new RuntimeException('PSE PUBLIC KEY MUST NEVER BE USED');
 return ['headers'=>[],'response'=>['code'=>200,'message'=>'OK'],'body'=>wp_json_encode(['output'=>[['content'=>[['type'=>'output_text','text'=>wp_json_encode(['reply'=>'Fixture proposed draft','action'=>['type'=>'create_post_draft','args'=>['title'=>'PSE isolated draft','content'=>'<p>Fixture</p>','product_lang'=>'vi']]])]]]]]),'cookies'=>[],'filename'=>null];
},10,3);
PHP
PSE_TEST_WP_LOAD="$PWD/wp-load.php" php wp-content/mu-plugins/tests/pse-ai-admin-mcp-regression.php
cat >fixture-seed.php <<'PHP'
<?php
require __DIR__.'/wp-load.php';
$public=array_key_first(PseAgentLLMProfiles::load()['profiles']);
PseAgentLLMProfiles::register('','Admin fixture','openai','gpt-4.1-mini','fixture-fake-key-admin');
$ids=array_keys(PseAgentLLMProfiles::load()['profiles']);$admin=array_values(array_diff($ids,[$public]))[0];
PseAgentLLMProfiles::saveQueues(['reception'=>[$public],'response'=>[$public],'admin'=>[$admin]]);
if(count(PseAiAdminRuntime::resources())!==1 || PseAiAdminRuntime::resources()[0]['name']!=='Admin fixture') throw new RuntimeException('Admin model isolation');
$user=get_user_by('login','fixtureauthor');
$token=esc_ai_connector_create_api_key($user->ID,'Local fixture');
if(is_wp_error($token)) throw new RuntimeException('fixture token creation failed');
$app=WP_Application_Passwords::create_new_application_password($user->ID,['name'=>'Fixture scoped app','app_id'=>ESC_AI_CONNECTOR_APP_ID]);
if(is_wp_error($app)) throw new RuntimeException('fixture scoped app creation failed');
$token['scoped_password']=$app[0];
file_put_contents(dirname(__DIR__).'/pse-fixture-token.json',wp_json_encode($token));chmod(dirname(__DIR__).'/pse-fixture-token.json',0600);
echo "PSE_ADMIN_QUEUE_ISOLATED\n";
PHP
php fixture-seed.php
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
