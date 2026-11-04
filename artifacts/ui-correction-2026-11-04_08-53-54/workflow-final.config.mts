import { defineConfig } from '/home/joshua/Workspace/Code/JavaScript/Scholoom/node_modules/@playwright/test/index.mjs';
export default defineConfig({
 testDir: '/home/joshua/Workspace/Code/JavaScript/Scholoom/tests/ui', outputDir: '/home/joshua/.cache/scholoom-ui-correction-XdMb40/workflow-final-results', workers: 1, retries: 0, timeout: 120000, globalTeardown: '/home/joshua/Workspace/Code/JavaScript/Scholoom/tests/ui/teardown.ts',
 reporter: [['list'], ['json', {outputFile:'/home/joshua/.cache/scholoom-ui-correction-XdMb40/workflow-final-results.json'}]], use:{baseURL:'http://127.0.0.1:6381',trace:'retain-on-failure',screenshot:'only-on-failure'},
 projects:[{name:'ui-browser',use:{uiHost:'browser'}},{name:'ui-electron',use:{uiHost:'electron'}}],
 webServer:{command:'node tests/fixtures/report-product/server.mjs',cwd:'/home/joshua/Workspace/Code/JavaScript/Scholoom',url:'http://127.0.0.1:6381/',reuseExistingServer:false,env:{SCHOOLOOM_DATA_DIR:'/home/joshua/.cache/scholoom-ui-correction-XdMb40/workflow-final-kernel',SCHOOLOOM_NODE_EXECUTABLE:process.execPath}}
});
