const path = require('path');

module.exports = {
  mode: 'production',
  target: 'webworker',
  entry: {
    extension: './src/extension.ts',
    'test/suite/index': './src/test/suite/index.ts'
  },
  output: {
    path: path.resolve(__dirname, 'dist/web'),
    filename: '[name].js',
    libraryTarget: 'commonjs',
    clean: true
  },
  resolve: {
    extensions: ['.ts', '.js'],
    mainFields: ['browser', 'module', 'main'],
    fallback: {}
  },
  module: {
    rules: [
      {
        test: /\.ts$/,
        exclude: /node_modules/,
        use: 'ts-loader'
      }
    ]
  },
  externals: {
    vscode: 'commonjs vscode'
  },
  optimization: {
    splitChunks: false,
    runtimeChunk: false
  },
  performance: { hints: false },
  devtool: 'nosources-source-map'
};
