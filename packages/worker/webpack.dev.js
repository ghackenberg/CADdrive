import { resolve } from 'path'

import { merge } from 'webpack-merge'

import { PruneStaleTsLoaderPlugin } from '../../scripts/webpack-ts-prune.mjs'
import { createCommonConfig } from './webpack.common.js'

const TS_LOADER_INSTANCE = 'worker-dev'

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
        static: false,
        port: 3005,
        headers: {
            'Cache-Control': 'no-store'
        },
        devMiddleware: {
            writeToDisk: false
        }
    },
    devtool: 'inline-source-map'
})
