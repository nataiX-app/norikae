# norikae

自分用の乗り換え検索（近鉄 長野線・南大阪線、Osaka Metro 御堂筋線の天王寺・なんば・淀屋橋・梅田・西中島南方・新大阪）。JR西日本と南海の時刻表は取り込まない。南海高野線の金剛・北野田・堺東・南海難波とJR環状線の区間は、Edge Function 経由で NAVITIME API（RapidAPI、月500回まで。キーは Supabase の Secrets `NAVITIME_KEY`）から取得し、保存しない。Yahoo!へのリンクも併記。時刻表データはこのリポジトリに含まない。
