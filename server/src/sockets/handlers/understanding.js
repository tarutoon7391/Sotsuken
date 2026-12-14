// 理解リアクション（understanding:send / understanding:round_start / understanding:round_end）— 担当：W2（v4.7）
// 結果は ack（任意）で { } / { error:{code,message} } を返す。
const { ERROR_CODES, ROLES } = require('@sotsuken/shared/constants');
const { CLIENT_EVENTS } = require('@sotsuken/shared/socket-events');
const { ApiError } = require('../../middleware/error');
const understanding = require('../../services/understanding');

function replyError(reply, eventName, err) {
  if (!(err instanceof ApiError)) console.error(`${eventName} でエラー:`, err);
  const e = err instanceof ApiError ? err : new ApiError(500, ERROR_CODES.INTERNAL_ERROR, 'サーバーエラーが発生しました');
  reply({ error: { code: e.code, message: e.message } });
}

module.exports = function register(io, socket) {
  const { user, role, lessonId } = socket.data;

  // 生徒：わかった／わからない／もう一度
  socket.on(CLIENT_EVENTS.UNDERSTANDING_SEND, async (payload, ack) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    try {
      if (role !== ROLES.STUDENT) throw new ApiError(403, ERROR_CODES.FORBIDDEN, 'この操作は生徒だけができます');
      await understanding.send(lessonId, user.id, payload && payload.type);
      reply({});
    } catch (err) {
      replyError(reply, CLIENT_EVENTS.UNDERSTANDING_SEND, err);
    }
  });

  // 先生：タイトルを付けて区切りを発動（開いている区切りは自動で締める）
  socket.on(CLIENT_EVENTS.UNDERSTANDING_ROUND_START, async (payload, ack) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    try {
      if (role !== ROLES.TEACHER) throw new ApiError(403, ERROR_CODES.FORBIDDEN, 'この操作は授業の先生だけができます');
      const round = await understanding.startRound(lessonId, payload && payload.title);
      reply({ round });
    } catch (err) {
      replyError(reply, CLIENT_EVENTS.UNDERSTANDING_ROUND_START, err);
    }
  });

  // 先生：開いている区切りを締める
  socket.on(CLIENT_EVENTS.UNDERSTANDING_ROUND_END, async (payload, ack) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    try {
      if (role !== ROLES.TEACHER) throw new ApiError(403, ERROR_CODES.FORBIDDEN, 'この操作は授業の先生だけができます');
      await understanding.endRound(lessonId);
      reply({});
    } catch (err) {
      replyError(reply, CLIENT_EVENTS.UNDERSTANDING_ROUND_END, err);
    }
  });
};
