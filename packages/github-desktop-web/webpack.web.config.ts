import * as path from 'path'
import * as webpack from 'webpack'
import * as fs from 'fs-extra'
import HtmlWebpackPlugin from 'html-webpack-plugin'
import MiniCssExtractPlugin from 'mini-css-extract-plugin'

const marktextProDesktopNodeModules = '/Users/scottcheng/Documents/GitHub/marktext-pro/packages/desktop/node_modules'
const marktextProRootNodeModules = '/Users/scottcheng/Documents/GitHub/marktext-pro/node_modules'
const marktextProPnpm = '/Users/scottcheng/Documents/GitHub/marktext-pro/node_modules/.pnpm'
const outDir = path.resolve(__dirname, '..', 'web-engines', 'github-desktop')

const copyStaticPlugin: webpack.WebpackPluginInstance = {
  apply(compiler) {
    compiler.hooks.afterEmit.tap('CopyGitHubDesktopWebStaticPlugin', () => {
      fs.copySync(
        path.resolve(__dirname, 'static', 'common'),
        path.resolve(outDir, 'static'),
        { overwrite: true }
      )
    })
  }
}

const config: webpack.Configuration = {
  mode: 'production',
  devtool: false,
  target: 'web',
  entry: { renderer: path.resolve(__dirname, 'src/ui/index') },
  output: {
    clean: true,
    filename: '[name].js',
    path: outDir
  },
  module: {
    rules: [
      {
        test: /\.tsx?$/,
        include: [
          path.resolve(__dirname, 'src'),
          path.resolve(__dirname, 'vendor'),
          path.resolve(__dirname, 'shims'),
          path.resolve(__dirname, 'shims-web')
        ],
        use: [
          {
            loader: 'ts-loader',
            options: {
              configFile: path.resolve(__dirname, 'tsconfig.renderer.json'),
              transpileOnly: true
            }
          }
        ],
        exclude: /node_modules/
      },
      {
        test: /\.(jpe?g|png|gif|ico|svg)$/,
        type: 'asset/resource',
        generator: {
          filename: 'assets/[name][ext]'
        }
      },
      {
        test: /\.cmd$/,
        type: 'asset/resource'
      },
      {
        test: /\.(scss|css)$/,
        use: [MiniCssExtractPlugin.loader, 'css-loader', 'sass-loader']
      }
    ]
  },
  resolve: {
    extensions: ['.js', '.ts', '.tsx'],
    modules: [marktextProDesktopNodeModules, marktextProRootNodeModules, 'node_modules'],
    aliasFields: ['browser', 'module', 'main'],
    alias: {
      electron$: path.resolve(__dirname, 'shims-web/electron.ts'),
      dugite$: path.resolve(__dirname, 'shims-web/dugite.ts'),
      'dugite/build/lib/errors$': path.join(marktextProDesktopNodeModules, 'dugite/build/lib/errors.js'),
      'dugite/build/lib/parse-error$': path.join(marktextProDesktopNodeModules, 'dugite/build/lib/parse-error.js'),
      'dugite/build/lib/parse-bad-config-value-error-info$': path.join(marktextProDesktopNodeModules, 'dugite/build/lib/parse-bad-config-value-error-info.js'),
      keytar$: path.resolve(__dirname, 'shims-web/keytar.ts'),
      fs$: path.resolve(__dirname, 'shims-web/fs.ts'),
      'fs/promises$': path.resolve(__dirname, 'shims-web/fs-promises.ts'),
      'fs-extra$': path.resolve(__dirname, 'shims-web/fs.ts'),
      os$: path.resolve(__dirname, 'shims-web/os.ts'),
      path$: path.resolve(__dirname, 'shims-web/path.ts'),
      'path-browserify': path.join(marktextProPnpm, 'path-browserify@1.0.1/node_modules/path-browserify/index.js'),
      crypto$: path.resolve(__dirname, 'shims-web/crypto.ts'),
      child_process$: path.resolve(__dirname, 'shims-web/child_process.ts'),
      net$: path.resolve(__dirname, 'shims-web/net.ts'),
      url$: path.resolve(__dirname, 'shims-web/url.ts'),
      util$: path.resolve(__dirname, 'shims-web/util.ts'),
      stream$: path.resolve(__dirname, 'shims-web/stream.ts'),
      timers$: path.resolve(__dirname, 'shims-web/timers.ts'),
      assert$: path.resolve(__dirname, 'shims-web/assert.js'),
      buffer: path.join(marktextProPnpm, 'buffer@5.7.1/node_modules/buffer/index.js'),
      events: path.join(marktextProPnpm, 'events@3.3.0/node_modules/events/events.js'),
      process: path.resolve(__dirname, 'shims-web/process.js'),
      'app-path': path.resolve(__dirname, 'shims-web/noop.ts'),
      which: path.resolve(__dirname, 'shims-web/noop.ts'),
      'fs-admin': path.resolve(__dirname, 'shims-web/noop.ts'),
      'registry-js': path.resolve(__dirname, 'shims-web/noop.ts'),
      '7zip': path.resolve(__dirname, 'shims-web/noop.ts'),
      'desktop-notifications/dist/notification-callback': path.resolve(__dirname, 'shims/desktop-notifications.ts'),
      'desktop-notifications': path.resolve(__dirname, 'shims/desktop-notifications.ts'),
      'desktop-trampoline': path.resolve(__dirname, 'vendor/desktop-trampoline/index.ts'),
      'windows-argv-parser': path.resolve(__dirname, 'vendor/windows-argv-parser/index.ts'),
      'process-proxy': path.resolve(__dirname, 'shims/process-proxy.ts'),
      '@github/copilot-sdk/dist/generated/rpc': path.resolve(__dirname, 'shims/copilot-sdk.ts'),
      '@github/copilot-sdk': path.resolve(__dirname, 'shims/copilot-sdk.ts'),
      'react/jsx-runtime': path.join(marktextProDesktopNodeModules, 'react/jsx-runtime.js')
    }
  },
  resolveLoader: {
    modules: [marktextProDesktopNodeModules, marktextProRootNodeModules, 'node_modules']
  },
  plugins: [
    new HtmlWebpackPlugin({
      template: path.join(__dirname, 'static', 'index.html'),
      chunks: ['renderer']
    }),
    new webpack.NormalModuleReplacementPlugin(/^node:/, resource => {
      resource.request = resource.request.replace(/^node:/, '')
    }),
    new webpack.NormalModuleReplacementPlugin(/trampoline-server$/, resource => {
      if (!resource.context.includes('shims-web')) {
        resource.request = path.resolve(__dirname, 'shims-web/trampoline-server.ts')
      }
    }),
    new webpack.ProvidePlugin({
      Buffer: ['buffer', 'Buffer'],
      process: path.resolve(__dirname, 'shims-web/process.js')
    }),
    new webpack.DefinePlugin({
      __OAUTH_CLIENT_ID__: JSON.stringify('Ov23litUr9K01OEyjQg3'),
      __OAUTH_SECRET__: JSON.stringify('352270fc1b27bf15896c44e30f094fa5ab9147bd'),
      __DARWIN__: JSON.stringify(process.platform === 'darwin'),
      __WIN32__: JSON.stringify(process.platform === 'win32'),
      __LINUX__: JSON.stringify(process.platform === 'linux'),
      __APP_NAME__: JSON.stringify('GitHub Desktop'),
      __APP_VERSION__: JSON.stringify('3.6.3'),
      __DEV__: JSON.stringify(false),
      __DEV_SECRETS__: JSON.stringify(false),
      __RELEASE_CHANNEL__: JSON.stringify('production'),
      __UPDATES_URL__: JSON.stringify(null),
      __ERROR_REPORTING_ENDPOINT__: 'undefined',
      __NON_FATAL_ERROR_REPORTING_ENDPOINT__: 'undefined',
      __SHA__: JSON.stringify('marktextpro'),
      __PROCESS_KIND__: JSON.stringify('ui'),
      'process.platform': JSON.stringify(process.platform),
      'process.env.NODE_ENV': JSON.stringify('production'),
      'process.env.TEST_ENV': 'undefined'
    }),
    new MiniCssExtractPlugin({ filename: 'renderer.css' }),
    copyStaticPlugin
  ]
}

export default config
