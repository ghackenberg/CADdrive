import { resolve } from 'path'

import { merge } from 'webpack-merge'

import common from './webpack.common.js'

export default merge(common, {
    mode: 'development',
    devServer: {
        static: [resolve('public'), resolve('../worker/public')],
        port: 3002,
        historyApiFallback: {
            rewrites: [
                { from: /./, to: '/index.html' }
            ]
        }
    },
    devtool: 'inline-source-map'
})