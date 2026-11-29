'use strict';

const pug = require('pug');
const Cookies = require('cookies');
const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

const util = require('./handler-util');
const { currentThemeKey } = require('../config');
const crypto = require('node:crypto');

const dayjs = require('dayjs');
const utc = require('dayjs/plugin/utc');
const timezone = require('dayjs/plugin/timezone');
const relativeTime = require('dayjs/plugin/relativeTime');

require('dayjs/locale/ja');
dayjs.locale('ja');
dayjs.extend(utc);
dayjs.extend(timezone);
dayjs.extend(relativeTime);
dayjs.tz.setDefault('Asia/Tokyo');

const oneTimeTokenMap = new Map();

async function handle(req, res) {
  const cookies = new Cookies(req, res);
  const currentTheme = cookies.get(currentThemeKey) || 'light';

  cookies.set(currentThemeKey, currentTheme, {
    maxAge: 30 * 86400 * 1000
  });

  switch (req.method) {
    case 'GET': {
      const posts = await prisma.post.findMany({
        orderBy: {
          createdAt: 'desc'
        }
      });

      posts.forEach((post) => {
        post.relativeCreatedAt = dayjs(post.createdAt).tz().fromNow();
        post.absoluteCreatedAt = dayjs(post.createdAt)
          .tz()
          .format('YYYY年MM月DD日 HH時mm分');
        post.displayStartDate = post.startDate
          ? dayjs(post.startDate).format('YYYY年MM月DD日')
          : '';
        post.displayEndDate = post.endDate
          ? dayjs(post.endDate).format('YYYY年MM月DD日')
          : '';
      });

      const oneTimeToken = crypto.randomBytes(32).toString('hex');
      oneTimeTokenMap.set(req.user, oneTimeToken);

      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8'
      });

      res.end(pug.renderFile('./views/posts.pug', {
        currentTheme,
        posts,
        user: req.user,
        oneTimeToken
      }));

      console.info(`旅行一覧を閲覧しました: user: ${req.user}`);
      break;
    }

    case 'POST': {
      let body = '';

      req.on('data', (chunk) => {
        body += chunk;
      });

      req.on('end', async () => {
        try {
          const params = new URLSearchParams(body);

          const title = (params.get('title') || '').trim();
          const destination = (params.get('destination') || '').trim();
          const content = (params.get('content') || '').trim();
          const memory = (params.get('memory') || '').trim();
          const startDate = params.get('startDate') || '';
          const endDate = params.get('endDate') || '';
          const budgetText = params.get('budget') || '';
          const requestedOneTimeToken = params.get('oneTimeToken');

          if (
            !requestedOneTimeToken ||
            oneTimeTokenMap.get(req.user) !== requestedOneTimeToken
          ) {
            util.handleBadRequest(req, res);
            return;
          }

          if (!title || !destination || !content) {
            util.handleBadRequest(req, res);
            return;
          }

          const validDate = (value) =>
            !value || (
              /^\d{4}-\d{2}-\d{2}$/.test(value) &&
              !Number.isNaN(Date.parse(value))
            );

          if (
            !validDate(startDate) ||
            !validDate(endDate) ||
            (startDate && endDate && startDate > endDate)
          ) {
            util.handleBadRequest(req, res);
            return;
          }

          let budget = null;

          if (budgetText !== '') {
            if (!/^\d+$/.test(budgetText) || !Number.isSafeInteger(Number(budgetText))) {
              util.handleBadRequest(req, res);
              return;
            }
            budget = Number(budgetText);
          }

          await prisma.post.create({
            data: {
              title,
              destination,
              content,
              memory: memory || null,
              startDate: startDate
                ? new Date(`${startDate}T00:00:00.000Z`)
                : null,
              endDate: endDate
                ? new Date(`${endDate}T00:00:00.000Z`)
                : null,
              budget,
              postedBy: req.user
            }
          });

          oneTimeTokenMap.delete(req.user);

          console.info(`旅行を登録しました: user: ${req.user}`);

          handleRedirectPosts(req, res);
        } catch (error) {
          console.error('旅行登録エラー:', error);
          res.writeHead(500, {
            'Content-Type': 'text/plain; charset=utf-8'
          });
          res.end('登録中にエラーが発生しました。');
        }
      });
      break;
    }

    default:
      util.handleBadRequest(req, res);
      break;
  }
}

function handleRedirectPosts(req, res) {
  res.writeHead(303, {
    'Location': '/posts'
  });
  res.end();
}

function handleDelete(req, res) {
  if (req.method !== 'POST') {
    util.handleBadRequest(req, res);
    return;
  }

  let body = '';

  req.on('data', (chunk) => {
    body += chunk;
  });

  req.on('end', async () => {
    try {
      const params = new URLSearchParams(body);
      const idText = params.get('id');
      const id = Number(idText);
      const requestedOneTimeToken = params.get('oneTimeToken');

      if (
        !Number.isSafeInteger(id) ||
        id <= 0 ||
        !requestedOneTimeToken ||
        oneTimeTokenMap.get(req.user) !== requestedOneTimeToken
      ) {
        util.handleBadRequest(req, res);
        return;
      }

      const post = await prisma.post.findUnique({
        where: { id }
      });

      if (!post || (req.user !== post.postedBy && req.user !== 'admin')) {
        util.handleBadRequest(req, res);
        return;
      }

      await prisma.post.delete({
        where: { id }
      });

      oneTimeTokenMap.delete(req.user);

      console.info(`旅行を削除しました: user: ${req.user}`);

      handleRedirectPosts(req, res);
    } catch (error) {
      console.error('旅行削除エラー:', error);
      res.writeHead(500, {
        'Content-Type': 'text/plain; charset=utf-8'
      });
      res.end('削除中にエラーが発生しました。');
    }
  });
}

module.exports = {
  handle,
  handleDelete
};