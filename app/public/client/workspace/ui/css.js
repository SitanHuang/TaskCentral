(function() {
  document.getElementById('splash').className = 'init';
  document.getElementById('splash-status').innerText = 'Loading CSS';

  if (window.chrome)
    document.body.classList.add("chrome");

  const links = [
    'libs/external/fontawesome/css/all.css',
    'libs/vendor/codicon.css',

    // components
    'libs/external/micromodal.css',
    'libs/ui/sliders.css?controls=1',

    // pure
    'libs/external/pure-min.css',
    'libs/external/grids-responsive-min.css',

    // d3
    'libs/external/d3_timeseries.min.css',

    'workspace/ui/index.css',

    'workspace/ui/views/home.css?layout=planning',
    'workspace/ui/views/details.css',
    'workspace/ui/views/gantt.css',
    'workspace/ui/views/log.css',
    'libs/ui/views/log/breakdown.css',
    'libs/ui/views/log/session.css',
    'workspace/ui/views/log/editor.css?future=1',
    'workspace/ui/views/log/picker.css',
    'workspace/ui/views/budgets.css?layout=treemap',
    'workspace/ui/views/metrics.css',
    'workspace/ui/views/forecast.css',
    'workspace/ui/views/settings.css',
    'libs/ui/ai-settings.css',
    'libs/ui/views/project_rules.css',
    'workspace/ui/views/plan.css',
    'workspace/ui/views/board.css?layout=planning',
    'libs/ui/plan-actions.css',
    'libs/ui/quickadd.css?controls=1',
    'workspace/ui/quickadd.css?controls=1',
    'workspace/ui/timer.css?layout=status-timer',

    'workspace/ui/themes/index.css',
    'libs/ui/themes/default-dark/colors.css',
    'libs/ui/themes/solarized/colors.css',
    'libs/ui/themes/solarized-dark/colors.css',
    'libs/ui/themes/pink/colors.css',
    'libs/ui/themes/pink-dark/colors.css',
    'libs/ui/themes/nord/colors.css',
    'libs/ui/themes/nord-dark/colors.css',
    'workspace/ui/workbench.css',
    'libs/ui/suggest.css?controls=1',
  ];

  const images = [
    'assets/nothing.png'
  ];

  const assets_length = links.length + images.length;

  let counter = 0;
  function link_onload() {
    document.getElementById('splash-status').innerText = `Loading assets ${counter + 1}/${assets_length}`;
    if (++counter >= assets_length) {
      // all stylesheets loaded
      document.getElementById('splash-status').innerText = 'Loading JS...';
      window.addEventListener('load', function() {
        // all js files loaded
        document.getElementById('splash-status').innerText = 'Downloading data...';

        back.init().then(function() {
          back.start_monitor();
          ui_update_sync_status();
          ui_menu_init();

          if (back.user.status >= 99)
            $('.su-only').removeClass("su-only");

          timer_restore();

          ui_settings_apply_user_stylesheets();

          // wait til transitions finish
          setTimeout(() => {
            document.getElementById('splash').remove();
            InterfaceChooser.firstVisit();
            ui_release_notice(back.data.settings.workspace !== undefined && !back.data.started);
          }, 200);
        });
      });
    }
  }

  images.forEach(x => {
    let img = new Image();
    img.src = x + '?releaseDate=' + encodeURIComponent(RELEASE_DATE + '-workspace1');
    img.onload = link_onload;
  });

  links.forEach(x => {
    var link = document.createElement('link');
    link.href = x + (x.includes('?') ? '&' : '?') + 'releaseDate=' + encodeURIComponent(RELEASE_DATE + '-workspace1');
    link.rel = 'stylesheet';
    link.type = 'text/css';
    link.onload = link_onload;
    document.getElementsByTagName('head')[0].appendChild(link);
  });
})();
