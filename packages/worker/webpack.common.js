import { resolve } from 'path'

import 'webpack'

export function createCommonConfig({ isDev = false, tsLoaderInstance } = {}) {
    const tsRule = isDev
        ? {
            test: /\.tsx?$/,
            use: {
                loader: 'ts-loader',
                options: {
                    ...(tsLoaderInstance ? { instance: tsLoaderInstance } : {}),
                    onlyCompileBundledFiles: true,
                    experimentalWatchApi: false
                }
            },
            exclude: /node_modules/
        }
        : {
            test: /\.tsx?$/,
            use: 'ts-loader',
            exclude: /node_modules/
        }

    return {
        stats: 'minimal',
        entry: {
            main: './src/main.ts',
            fem: './src/fem.ts'
        },
        module: {
            rules: [
                tsRule,
                {
                    test: /\.(wasm)$/i,
                    type: 'asset/resource',
                    generator: {
                        filename: 'modules/worker/[hash][ext][query]'
                    }
                }
            ]
        },
        resolve: {
            alias: {
                three: resolve('../../node_modules/three')
            },
            fallback: {
                child_process: false,
                crypto: false,
                fs: false,
                path: false
            },
            extensions: ['.ts', '.js']
        },
        output: {
            path: resolve('public'),
            filename: 'scripts/worker/[name].js',
            publicPath: '/',
            clean: !isDev
        }
    }
}

export default createCommonConfig()
