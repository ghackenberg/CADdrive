import { copyFileSync, existsSync, mkdirSync, readdirSync } from 'fs'
import { join, resolve } from 'path'

import HtmlWebpackPlugin from 'html-webpack-plugin'
import webpack from 'webpack'
const { NormalModuleReplacementPlugin, ProvidePlugin } = webpack

function copyDirRecursive(srcDir, destDir) {
    if (!existsSync(srcDir)) {
        return
    }
    mkdirSync(destDir, { recursive: true })
    for (const entry of readdirSync(srcDir, { withFileTypes: true })) {
        const srcPath = join(srcDir, entry.name)
        const destPath = join(destDir, entry.name)
        if (entry.isDirectory()) {
            copyDirRecursive(srcPath, destPath)
        } else {
            copyFileSync(srcPath, destPath)
        }
    }
}

class CopyWorkerAssetsPlugin {
    apply(compiler) {
        compiler.hooks.afterEmit.tap('CopyWorkerAssetsPlugin', () => {
            const workerPublic = resolve('../worker/public')
            const frontendPublic = resolve('public')
            copyDirRecursive(join(workerPublic, 'scripts', 'worker'), join(frontendPublic, 'scripts', 'worker'))
            copyDirRecursive(join(workerPublic, 'modules', 'worker'), join(frontendPublic, 'modules', 'worker'))
        })
    }
}

export default {
    stats: 'minimal',
    entry: './src/scripts/main.tsx',
    module: {
        rules: [
            {
                test: /\.tsx?$/,
                use: 'ts-loader',
                exclude: /node_modules/,
            },{
                test: /\.(wasm)$/i,
                type: 'asset/resource',
                generator: {
                    filename: 'modules/frontend/[hash][ext][query]'
                }
            },{
                test: /\.(css)$/i,
                use: ['style-loader', 'css-loader']
            },{
                test: /\.(png|svg|jpg|jpeg|gif)$/i,
                type: 'asset/resource',
                generator: {
                    filename: 'images/frontend/[hash][ext][query]'
                }
            },{
                test: /\.(woff|woff2|eot|ttf|otf)$/i,
                type: 'asset/resource',
                generator: {
                    filename: 'fonts/frontend/[hash][ext][query]'
                }
            }
        ],
    },
    resolve: {
        alias: {
            'three': resolve('../../node_modules/three')
        },
        fallback: {
            'crypto': false,
            'http': false,
            'https': false,
            'fs': false,
            'os': false,
            'path': false,
            'stream': false,
            'util': false,
            'zlib': false,
            '@nestjs/common': false,
            '@nestjs/core': false,
            '@nestjs/mapped-types': false,
            '@nestjs/microservices': false,
            '@nestjs/swagger': false
        },
        extensions: ['.tsx', '.ts', '.mjs', '.js'],
    },
    plugins: [
        new NormalModuleReplacementPlugin(/node:/, resource => {
            return resource.request = resource.request.replace(/node:/, "")
        }),
        new ProvidePlugin({
            Buffer: ['buffer', 'Buffer'],
            process: 'process/browser.js'
        }),
        new HtmlWebpackPlugin({
            publicPath: '/',
            template: './src/index.html',
            title: 'CADdrive — Playful 3D Brick CAD & Variants',
            filename: 'index.html'
        }),
        new HtmlWebpackPlugin({
            publicPath: '/',
            template: './src/index.html',
            title: 'CADdrive — Playful 3D Brick CAD & Variants',
            filename: '404.html'
        }),
        new CopyWorkerAssetsPlugin()
    ],
    output: {
        path: resolve('public'),
        filename: 'scripts/frontend/[name].[contenthash:12].js',
        chunkFilename: 'scripts/frontend/[id].[contenthash:12].js',
        clean: true
    }
}