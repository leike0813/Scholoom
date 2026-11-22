use std::path::PathBuf;
use std::sync::OnceLock;

use typst::foundations::Bytes;
use typst::text::{Font, FontBook, FontInfo};
use typst::utils::LazyHash;

enum FontSource {
    Embedded { data: &'static [u8], index: u32 },
    System { path: PathBuf, index: u32 },
}

pub struct Fonts {
    pub book: LazyHash<FontBook>,
    sources: Vec<FontSource>,
    loaded: Vec<OnceLock<Option<Font>>>,
}

impl Fonts {
    pub fn load() -> Self {
        let mut book = FontBook::new();
        let mut sources = Vec::new();

        for data in typst_assets::fonts() {
            for (index, info) in FontInfo::iter(data).enumerate() {
                book.push(info);
                sources.push(FontSource::Embedded {
                    data,
                    index: index as u32,
                });
            }
        }

        // Keep embedded font priority while registering system metadata without
        // reading and copying each system font file during startup.
        let mut system = fontdb::Database::new();
        system.load_system_fonts();
        let mut seen = std::collections::HashSet::new();
        for face in system.faces() {
            if !seen.insert(face.post_script_name.clone()) {
                continue;
            }

            let Some((info, path)) = system.with_face_data(face.id, |data, _| {
                (
                    FontInfo::new(data, face.index),
                    match &face.source {
                        fontdb::Source::File(path) | fontdb::Source::SharedFile(path, _) => {
                            Some(path.clone())
                        }
                        fontdb::Source::Binary(_) => None,
                    },
                )
            }) else {
                continue;
            };
            let (Some(info), Some(path)) = (info, path) else {
                continue;
            };

            book.push(info);
            sources.push(FontSource::System {
                path,
                index: face.index,
            });
        }

        let loaded = (0..sources.len()).map(|_| OnceLock::new()).collect();
        Self {
            book: LazyHash::new(book),
            sources,
            loaded,
        }
    }

    pub fn get(&self, index: usize) -> Option<Font> {
        let source = self.sources.get(index)?;
        self.loaded[index]
            .get_or_init(|| match source {
                FontSource::Embedded { data, index } => Font::new(Bytes::new(*data), *index),
                FontSource::System { path, index } => {
                    Font::new(Bytes::new(std::fs::read(path).ok()?), *index)
                }
            })
            .clone()
    }
}

#[cfg(test)]
mod tests {
    use super::Fonts;

    #[test]
    fn bundled_fonts_cover_default_and_math() {
        let fonts = Fonts::load();
        assert!(fonts.book.contains_family("libertinus serif"));
        assert!(fonts.book.contains_family("new computer modern math"));
        assert!(fonts.book.contains_family("dejavu sans mono"));
        assert!(fonts.loaded.iter().all(|font| font.get().is_none()));
    }

    #[test]
    fn get_lazily_loads_and_caches_a_font() {
        let fonts = Fonts::load();
        let index = (0..fonts.sources.len())
            .find(|&index| matches!(fonts.sources[index], super::FontSource::Embedded { .. }))
            .unwrap();

        let font = fonts.get(index).expect("embedded font should load");
        assert!(fonts.loaded[index].get().unwrap().is_some());
        assert_eq!(font.info(), fonts.get(index).unwrap().info());
        assert!(
            fonts
                .loaded
                .iter()
                .enumerate()
                .all(|(i, slot)| { i == index || slot.get().is_none() })
        );
    }

    #[test]
    fn registered_system_fonts_load_by_index() {
        let fonts = Fonts::load();
        if let Some(index) = fonts
            .sources
            .iter()
            .position(|source| matches!(source, super::FontSource::System { .. }))
        {
            assert!(fonts.loaded[index].get().is_none());
            assert_eq!(
                fonts.get(index).unwrap().info(),
                fonts.book.info(index).unwrap()
            );
        }
    }
}
