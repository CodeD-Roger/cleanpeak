#!/usr/bin/env perl
# Contrôle anti-secrets, BLOQUANT, de ce qui va être distribué.
#
# Pourquoi : les installateurs et archives de mise à jour sont publiés sur un dépôt
# PUBLIC (CodeD-Roger/cleanpeak-releases — public parce que l'updater de l'app
# télécharge sans jeton ; un dépôt privé obligerait à embarquer un jeton GitHub
# dans l'app, ce qui serait pire). CodeD-Roger a exigé qu'aucun jeton ni clé ne
# puisse partir avec : ce script le garantit au lieu de le promettre.
#
# Usage : perl scripts/scan-secrets.pl <fichier|dossier>...
#   Variables d'environnement facultatives SCAN_LITERAL_* : valeurs exactes de
#   secrets (clé de signature, jeton de publication…) à rechercher telles
#   quelles. Leur valeur n'est jamais affichée.
# Sortie : 0 si rien trouvé, 1 sinon (le fichier et le TYPE de secret sont
# indiqués, jamais la valeur).
use strict;
use warnings;
use File::Find;

my %motifs = (
  'jeton GitHub classique'      => qr/\bgh[pousr]_[A-Za-z0-9]{36,}/,
  'jeton GitHub à grain fin'    => qr/\bgithub_pat_[A-Za-z0-9_]{40,}/,
  # En-tête PEM SUIVI d'un corps base64 : les bibliothèques TLS contiennent
  # l'en-tête seul comme constante de parsing, ce n'est pas une clé.
  'clé privée PEM'              => qr/-----BEGIN (?:[A-Z]+ )*PRIVATE KEY-----\s*[A-Za-z0-9+\/=]{40}/,
  # Clé de signature Tauri/minisign, en clair ou encodée base64 (format de
  # TAURI_SIGNING_PRIVATE_KEY).
  'clé de signature Tauri'      => qr/rsign encrypted secret key|dW50cnVzdGVkIGNvbW1lbnQ6IHJzaWduIGVuY3J5cHRlZCBzZWNyZXQga2V5/,
  'clé AWS'                     => qr/\bAKIA[0-9A-Z]{16}\b/,
  'jeton Slack'                 => qr/\bxox[abprs]-[A-Za-z0-9-]{10,}/,
  'clé d\'API OpenAI/Anthropic' => qr/\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{32,}/,
  'jeton Google (refresh/accès)' => qr/\b1\/\/0[A-Za-z0-9_-]{30,}|\bya29\.[A-Za-z0-9_-]{30,}/,
);

my @litteraux = map { [$_, $ENV{$_}] }
  grep { /^SCAN_LITERAL_/ && length($ENV{$_}) >= 8 } sort keys %ENV;

die "Usage : $0 <fichier|dossier>...\n" unless @ARGV;

my ($fichiers, $trouves) = (0, 0);
my @cibles;
find({ wanted => sub { push @cibles, $File::Find::name if -f $_ && !-l $_ }, no_chdir => 1 }, @ARGV);

for my $f (@cibles) {
  open(my $fh, '<:raw', $f) or die "Lecture impossible : $f ($!)\n";
  local $/;
  my $contenu = <$fh>;
  close $fh;
  $fichiers++;
  for my $nom (sort keys %motifs) {
    if ($contenu =~ $motifs{$nom}) {
      print "SECRET ($nom) dans $f\n";
      $trouves++;
    }
  }
  for my $l (@litteraux) {
    if (index($contenu, $l->[1]) >= 0) {
      print "SECRET (valeur de $l->[0]) dans $f\n";
      $trouves++;
    }
  }
}

die "Aucun fichier analysé : chemin vide ou erroné.\n" if $fichiers == 0;
if ($trouves) {
  print "$trouves secret(s) trouvé(s) dans $fichiers fichier(s) : publication bloquée.\n";
  exit 1;
}
print "Aucun secret dans $fichiers fichier(s) analysé(s).\n";
exit 0;
