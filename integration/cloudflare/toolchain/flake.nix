{
  description = "Locked hosted-registry Node toolchain; native Forge pins stay independent";
  inputs.nixpkgs.url = "github:NixOS/nixpkgs/898d20eb25585b8c1943adfe41b3da52a14f4575";
  outputs = { self, nixpkgs }: {
    devShells = nixpkgs.lib.genAttrs [ "x86_64-linux" "aarch64-darwin" ] (system:
      let pkgs = import nixpkgs { inherit system; }; in {
        default = pkgs.mkShellNoCC { packages = [ pkgs.nodejs_24 ]; };
      });
  };
}
