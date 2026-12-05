import { resolve } from 'path'

import { merge } from 'webpack-merge'

import { PruneStaleTsLoaderPlugin } from '../../scripts/webpack-ts-prune.mjs'
import { createCommonConfig } from './webpack.common.js'

const TS_LOADER_INSTANCE = 'frontend-dev'

export default merge(createCommonConfig({ isDev: true, tsLoaderInstance: TS_LOADER_INSTANCE }), {
    mode: 'development',
    cache: {
        type: 'memory',
        maxGenerations: 1
    },
    plugins: [
        new PruneStaleTsLoaderPlugin({
            instance: TS_LOADER_INSTANCE,
            onlyCompileBundledFiles: true
        })
    ],
    devServer: {
        static: [
            {
                directory: resolve('../worker/public'),
                watch: true
            }
        ],
        port: 3002,
        headers: {
            'Cache-Control': 'no-store'
        },
        devMiddleware: {
            writeToDisk: false
        },
        historyApiFallback: {
            rewrites: [
                { from: /./, to: '/index.html' }
            ]
        }
    },
    devtool: 'inline-source-map'
})
