const {
  Client,
  GatewayIntentBits,
  SlashCommandBuilder,
  REST,
  Routes,
  EmbedBuilder
} = require("discord.js");

const {
  joinVoiceChannel,
  createAudioPlayer,
  createAudioResource,
  AudioPlayerStatus,
  VoiceConnectionStatus,
  NoSubscriberBehavior,
  entersState
} = require("@discordjs/voice");

const play = require("play-dl");

const TOKEN = process.env.TOKEN;
const CLIENT_ID = process.env.CLIENT_ID;
const GUILD_ID = process.env.GUILD_ID;

if (!TOKEN || !CLIENT_ID || !GUILD_ID) {
  console.error("❌ تأكد من TOKEN و CLIENT_ID و GUILD_ID");
  process.exit(1);
}

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildVoiceStates
  ]
});

const music = new Map();

/* =========================
   الأوامر
========================= */

const commands = [

  new SlashCommandBuilder()
    .setName("play")
    .setDescription("تشغيل أغنية")
    .addStringOption(option =>
      option
        .setName("query")
        .setDescription("اسم الأغنية أو رابط YouTube")
        .setRequired(true)
    ),

  new SlashCommandBuilder()
    .setName("skip")
    .setDescription("تخطي الأغنية"),

  new SlashCommandBuilder()
    .setName("stop")
    .setDescription("إيقاف الموسيقى"),

  new SlashCommandBuilder()
    .setName("pause")
    .setDescription("إيقاف مؤقت"),

  new SlashCommandBuilder()
    .setName("resume")
    .setDescription("استكمال التشغيل"),

  new SlashCommandBuilder()
    .setName("queue")
    .setDescription("عرض قائمة الأغاني"),

  new SlashCommandBuilder()
    .setName("nowplaying")
    .setDescription("عرض الأغنية الحالية"),

  new SlashCommandBuilder()
    .setName("volume")
    .setDescription("تغيير مستوى الصوت")
    .addIntegerOption(option =>
      option
        .setName("level")
        .setDescription("من 1 إلى 100")
        .setMinValue(1)
        .setMaxValue(100)
        .setRequired(true)
    ),

  new SlashCommandBuilder()
    .setName("panel")
    .setDescription("إرسال لوحة التحكم بالموسيقى")

].map(command => command.toJSON());

/* =========================
   تسجيل الأوامر
========================= */

const rest = new REST({
  version: "10"
}).setToken(TOKEN);

async function registerCommands() {

  await rest.put(
    Routes.applicationGuildCommands(
      CLIENT_ID,
      GUILD_ID
    ),
    {
      body: commands
    }
  );

  console.log("✅ تم تسجيل أوامر F16 Music");
}

/* =========================
   Music State
========================= */

function getMusic(guildId) {

  if (!music.has(guildId)) {

    const player = createAudioPlayer({
      behaviors: {
        noSubscriber:
          NoSubscriberBehavior.Play
      }
    });

    const state = {
      queue: [],
      current: null,
      connection: null,
      player,
      volume: 80,
      paused: false
    };

    player.on(
      AudioPlayerStatus.Idle,
      () => {
        playNext(guildId);
      }
    );

    player.on(
      "error",
      error => {

        console.error(
          "❌ Music Error:",
          error.message
        );

        state.current = null;

        playNext(guildId);
      }
    );

    music.set(guildId, state);
  }

  return music.get(guildId);
}

/* =========================
   Voice
========================= */

async function connectVoice(member) {

  const channel = member.voice.channel;

  if (!channel) {
    throw new Error(
      "يجب دخول روم صوتي."
    );
  }

  const connection = joinVoiceChannel({

    channelId: channel.id,

    guildId: channel.guild.id,

    adapterCreator:
      channel.guild.voiceAdapterCreator,

    selfDeaf: true

  });

  await entersState(
    connection,
    VoiceConnectionStatus.Ready,
    30000
  );

  return connection;
}

/* =========================
   تشغيل التالي
========================= */

async function playNext(guildId) {

  const state = music.get(guildId);

  if (!state) return;

  const song = state.queue.shift();

  if (!song) {

    state.current = null;

    return;
  }

  try {

    state.current = song;

    console.log(
      "🎵 تشغيل:",
      song.title
    );

    const stream = await play.stream(
      song.url,
      {
        discordPlayerCompatibility: true
      }
    );

    const resource =
      createAudioResource(
        stream.stream,
        {
          inputType: stream.type,
          inlineVolume: true
        }
      );

    if (resource.volume) {

      resource.volume.setVolume(
        state.volume / 100
      );
    }

    state.player.play(resource);

    state.connection.subscribe(
      state.player
    );

  } catch (error) {

    console.error(
      "❌ خطأ تشغيل:",
      error
    );

    state.current = null;

    playNext(guildId);
  }
}

/* =========================
   البحث عن الأغنية
========================= */

async function findSong(query) {

  if (
    play.yt_validate(query)
    === "video"
  ) {

    const info =
      await play.video_basic_info(
        query
      );

    return {
      title:
        info.video_details.title,

      url:
        info.video_details.url,

      thumbnail:
        info.video_details.thumbnails?.[0]?.url ||
        null
    };
  }

  const results =
    await play.search(
      query,
      {
        limit: 1,
        source: {
          youtube: "video"
        }
      }
    );

  if (!results.length) {
    return null;
  }

  return {
    title: results[0].title,
    url: results[0].url,
    thumbnail:
      results[0].thumbnails?.[0]?.url ||
      null
  };
}

/* =========================
   READY
========================= */

client.once(
  "ready",
  async () => {

    console.log(
      `🎵 F16 Music Online: ${client.user.tag}`
    );

    await registerCommands();

    client.user.setActivity(
      "🎵 F16 Music",
      {
        type: 2
      }
    );
  }
);

/* =========================
   INTERACTIONS
========================= */

client.on(
  "interactionCreate",
  async interaction => {

    if (!interaction.isChatInputCommand())
      return;

    const command =
      interaction.commandName;

    try {

      /* PLAY */

      if (command === "play") {

        const member =
          interaction.member;

        if (!member.voice.channel) {

          return interaction.reply({
            content:
              "🎧 ادخل الروم الصوتي أولًا.",
            ephemeral: true
          });
        }

        await interaction.deferReply();

        const query =
          interaction.options.getString(
            "query"
          );

        const state =
          getMusic(
            interaction.guild.id
          );

        if (!state.connection) {

          state.connection =
            await connectVoice(
              member
            );
        }

        const song =
          await findSong(query);

        if (!song) {

          return interaction.editReply(
            "❌ ما حصلت الأغنية."
          );
        }

        state.queue.push(song);

        const wasPlaying =
          state.current !== null;

        if (!wasPlaying) {

          await playNext(
            interaction.guild.id
          );
        }

        const embed =
          new EmbedBuilder()
            .setTitle("🎵 F16 Music")
            .setDescription(
              `تمت إضافة **${song.title}** إلى القائمة.`
            )
            .setColor(0x5865F2);

        if (song.thumbnail) {
          embed.setThumbnail(
            song.thumbnail
          );
        }

        return interaction.editReply({
          embeds: [embed]
        });
      }

      /* SKIP */

      if (command === "skip") {

        const state =
          getMusic(
            interaction.guild.id
          );

        if (!state.current) {

          return interaction.reply(
            "❌ لا توجد أغنية."
          );
        }

        state.player.stop();

        return interaction.reply(
          "⏭️ تم التخطي."
        );
      }

      /* STOP */

      if (command === "stop") {

        const state =
          getMusic(
            interaction.guild.id
          );

        state.queue = [];

        state.current = null;

        state.player.stop();

        if (state.connection) {

          state.connection.destroy();

          state.connection = null;
        }

        return interaction.reply(
          "⏹️ تم إيقاف الموسيقى وخروج البوت."
        );
      }

      /* PAUSE */

      if (command === "pause") {

        const state =
          getMusic(
            interaction.guild.id
          );

        state.player.pause();

        state.paused = true;

        return interaction.reply(
          "⏸️ تم إيقاف الأغنية مؤقتًا."
        );
      }

      /* RESUME */

      if (command === "resume") {

        const state =
          getMusic(
            interaction.guild.id
          );

        state.player.unpause();

        state.paused = false;

        return interaction.reply(
          "▶️ تم استكمال الأغنية."
        );
      }

      /* QUEUE */

      if (command === "queue") {

        const state =
          getMusic(
            interaction.guild.id
          );

        if (
          !state.current &&
          !state.queue.length
        ) {

          return interaction.reply(
            "📭 القائمة فارغة."
          );
        }

        let text = "";

        if (state.current) {

          text +=
            `🎵 **الآن:** ${state.current.title}\n\n`;
        }

        state.queue
          .slice(0, 10)
          .forEach(
            (song, index) => {

              text +=
                `${index + 1}. ${song.title}\n`;
            }
          );

        return interaction.reply({
          embeds: [
            new EmbedBuilder()
              .setTitle("📜 Music Queue")
              .setDescription(text)
              .setColor(0x5865F2)
          ]
        });
      }

      /* NOW PLAYING */

      if (command === "nowplaying") {

        const state =
          getMusic(
            interaction.guild.id
          );

        if (!state.current) {

          return interaction.reply(
            "📭 لا توجد أغنية حاليًا."
          );
        }

        const embed =
          new EmbedBuilder()
            .setTitle("🎵 الآن يتم التشغيل")
            .setDescription(
              `**${state.current.title}**`
            )
            .setColor(0x5865F2);

        if (state.current.thumbnail) {

          embed.setImage(
            state.current.thumbnail
          );
        }

        return interaction.reply({
          embeds: [embed]
        });
      }

      /* VOLUME */

      if (command === "volume") {

        const state =
          getMusic(
            interaction.guild.id
          );

        const level =
          interaction.options.getInteger(
            "level"
          );

        state.volume = level;

        return interaction.reply(
          `🔊 تم ضبط الصوت على **${level}%**`
        );
      }

      /* PANEL */

      if (command === "panel") {

        const embed =
          new EmbedBuilder()
            .setTitle("🎵 F16 MUSIC")
            .setDescription(
              "لوحة التحكم بالموسيقى\n\n" +
              "استخدم الأوامر الموجودة أسفل اللوحة للتحكم بالموسيقى.\n\n" +
              "🎵 `/play` تشغيل\n" +
              "⏸️ `/pause` إيقاف مؤقت\n" +
              "▶️ `/resume` استكمال\n" +
              "⏭️ `/skip` التالي\n" +
              "📜 `/queue` القائمة\n" +
              "🔊 `/volume` الصوت\n" +
              "⏹️ `/stop` إيقاف"
            )
            .setColor(0x5865F2);

        return interaction.reply({
          embeds: [embed]
        });
      }

    } catch (error) {

      console.error(
        "❌ Command Error:",
        error
      );

      if (
        interaction.deferred ||
        interaction.replied
      ) {

        return interaction.editReply(
          "❌ حدث خطأ أثناء تنفيذ الأمر."
        ).catch(() => {});

      }

      return interaction.reply({
        content:
          "❌ حدث خطأ أثناء تنفيذ الأمر.",
        ephemeral: true
      }).catch(() => {});
    }
  }
);

/* =========================
   LOGIN
========================= */

client.login(TOKEN);
