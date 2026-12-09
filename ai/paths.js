/*
 * Files are found the way the Rust server finds them (User::data_path_app),
 * as in app/res/storage/S/i/t/SitanHuang, and so no folder grows with the
 * number of users.
 */

const path = require('path');

const APP_DIR = path.resolve(process.env.TC_APP_DIR || 'app');

// the characters that sign-up allows; each folder is one character, and so
// only a whole name of . or .. could leave the storage folder
const USERNAME = /^[A-Za-z0-9_.-]{1,64}$/;

function validUser(user) {
  return typeof user == 'string' && USERNAME.test(user) && user != '.' && user != '..';
}

/** the user's data file */
function dataPath(user) {
  if (!validUser(user)) throw new Error('Invalid user name.');
  return path.join(APP_DIR, 'res/storage', ...user.slice(0, 3).padEnd(3, '_'), user);
}

/** the user's AI settings, tokens and recent calls, beside the data file */
function aiPath(user) {
  return dataPath(user) + '.ai';
}

module.exports = { APP_DIR, validUser, dataPath, aiPath };
